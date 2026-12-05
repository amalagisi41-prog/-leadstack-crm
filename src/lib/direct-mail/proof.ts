import "server-only";

import { createHash } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import { loadLobSecrets } from "@/lib/comms/sub-account-secrets";
import type { SubAccountDoc } from "@/types";
import type { MailAddress, MailCampaignDoc, MailProof, MailProofApproval } from "@/types/direct-mail";
import { campaignsCol, campaignVars, loadWorkspaceIdentity, resolveAudience } from "./campaigns-service";
import { createLobProofPiece, getLobRendering, LobError, lobImageIsReady } from "./lob-client";
import { MAIL_TEMPLATES, missingRequired, type MailMergeVars } from "./templates";

/**
 * Proof-approval gate for Live sends.
 *
 * Lob's Test environment renders real proofs without printing, mailing, or
 * charging, so the proof is a Test piece made with the workspace's own Test
 * key. The user approves THAT rendering; the approval is bound to a
 * fingerprint of everything that changes what prints (template, merge copy,
 * return address, QR destination). Edit any of it and the approval no longer
 * matches, so a Live send is blocked until the new design is re-rendered and
 * re-approved.
 */

/** Design inputs that change what prints. The recipient's name/address are
 *  per-piece data, not design, so they're excluded. */
function templateHash(key: MailCampaignDoc["templateKey"]): string | null {
  const t = (MAIL_TEMPLATES as Record<string, { front?: string; back?: string; file?: string } | undefined>)[key];
  if (!t) return null;
  return createHash("sha256").update(JSON.stringify([t.front ?? null, t.back ?? null, t.file ?? null])).digest("hex").slice(0, 16);
}

export function designFingerprint(input: {
  campaign: Pick<MailCampaignDoc, "templateKey" | "format" | "landingUrl">;
  vars: MailMergeVars;
  sender: MailAddress | null;
}): string {
  const { recipient_name: _name, ...design } = input.vars;
  void _name;
  const payload = JSON.stringify({
    t: input.campaign.templateKey,
    // The template's own markup: a design change shipped in code must
    // re-render the proof and re-lock any approval of the old design.
    h: templateHash(input.campaign.templateKey),
    f: input.campaign.format,
    l: input.campaign.landingUrl,
    v: Object.keys(design)
      .sort()
      .map((k) => [k, design[k as keyof typeof design]]),
    s: input.sender ?? null,
  });
  return createHash("sha256").update(payload).digest("hex").slice(0, 32);
}

export async function currentFingerprint(
  subAccountId: string,
  sub: SubAccountDoc,
  campaign: MailCampaignDoc,
): Promise<{ fingerprint: string; vars: MailMergeVars }> {
  const identity = await loadWorkspaceIdentity(subAccountId);
  const vars = campaignVars(campaign, identity, "");
  return { fingerprint: designFingerprint({ campaign, vars, sender: sub.directMailConfig?.sender ?? null }), vars };
}

/** Whether a Live send is allowed by the proof gate, and if not, why. */
export function proofGate(
  campaign: Pick<MailCampaignDoc, "proof" | "proofApproval">,
  fingerprint: string,
): { approved: boolean; reason: string | null } {
  const proof = campaign.proof ?? null;
  const approval = campaign.proofApproval ?? null;
  if (!proof || proof.fingerprint !== fingerprint) {
    return { approved: false, reason: "Render a proof of this design and approve it before a live send." };
  }
  if (proof.status !== "ready") {
    return { approved: false, reason: "Lob is still rendering the proof. Approve it once it appears." };
  }
  if (!approval || approval.fingerprint !== fingerprint || approval.lobProofId !== proof.lobId) {
    return { approved: false, reason: "Approve the rendered proof before a live send." };
  }
  return { approved: true, reason: null };
}

export class ProofError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** Creates (or re-uses) Lob's Test-environment rendering of the current design. */
export async function renderProof(input: {
  subAccountId: string;
  sub: SubAccountDoc;
  campaign: MailCampaignDoc;
}): Promise<MailProof> {
  const { subAccountId, sub, campaign } = input;
  const template = MAIL_TEMPLATES[campaign.templateKey];
  const sender = sub.directMailConfig?.sender ?? null;
  if (!sender) throw new ProofError("Add your return address in Settings → Direct Mail first.", 409);
  const { testApiKey } = await loadLobSecrets(subAccountId);
  if (!testApiKey) {
    throw new ProofError(
      "Add your Lob Test key in Settings → Direct Mail. Proofs are rendered in Lob's Test environment, so nothing is printed or charged.",
      409,
    );
  }

  const { fingerprint, vars } = await currentFingerprint(subAccountId, sub, campaign);
  const missing = missingRequired(template, vars);
  if (missing.length) {
    throw new ProofError(`Fill in ${missing.map((k) => k.replace(/_/g, " ")).join(", ")} before rendering a proof.`, 422);
  }
  if (!/^https:\/\//.test(campaign.landingUrl)) {
    throw new ProofError("Add the https landing page for the QR code before rendering a proof.", 422);
  }

  // Already rendered for this exact design: keep it (and any approval).
  if (campaign.proof && campaign.proof.fingerprint === fingerprint && campaign.proof.status !== "failed") {
    return campaign.proof;
  }

  // A real recipient makes the proof realistic; the workspace's own return
  // address stands in when the audience has nobody mailable yet.
  const { recipients } = await resolveAudience(subAccountId, campaign.audience);
  const first = recipients.find((r) => !r.skippedReason);
  const to: MailAddress = first?.to ?? sender;
  const name = first?.name ?? "";

  let lobId: string;
  try {
    const res = await createLobProofPiece(testApiKey, {
      campaignId: campaign.id,
      format: template.format,
      to,
      from: sender,
      front: template.front,
      back: template.back,
      file: template.file,
      mergeVariables: { ...vars, recipient_name: name || "Neighbor" },
      // The proof is never mailed, so the QR points straight at the landing page.
      qrRedirectUrl: campaign.landingUrl,
      description: `${campaign.code} PROOF (Test environment, not mailed)`,
      idempotencyKey: `proof_${campaign.id}_${fingerprint.slice(0, 16)}`,
    });
    lobId = res.id;
  } catch (err) {
    throw new ProofError(err instanceof LobError ? `Lob couldn't render the proof: ${err.message}` : "Lob couldn't render the proof.", 502);
  }

  const proof: MailProof = {
    lobId,
    fingerprint,
    status: "rendering",
    pageImages: [],
    pdfUrl: null,
    error: null,
    createdAt: new Date().toISOString(),
    renderedAt: null,
  };
  await campaignsCol().doc(campaign.id).update({ proof, updatedAt: FieldValue.serverTimestamp() });
  return refreshProof({ subAccountId, campaign: { ...campaign, proof } });
}

/**
 * Re-reads the proof from Lob. Lob re-signs its links on every read, so this
 * also keeps the images viewable after the old links expire.
 */
export async function refreshProof(input: { subAccountId: string; campaign: MailCampaignDoc }): Promise<MailProof> {
  const { subAccountId, campaign } = input;
  const proof = campaign.proof;
  if (!proof) throw new ProofError("No proof has been rendered yet.", 404);
  const { testApiKey } = await loadLobSecrets(subAccountId);
  if (!testApiKey) throw new ProofError("Your Lob Test key is no longer connected.", 409);

  let next: MailProof;
  try {
    const r = await getLobRendering(testApiKey, campaign.format, proof.lobId);
    const pages = campaign.format === "postcard_4x6" ? r.pageImages.slice(0, 2) : r.pageImages.slice(0, 1);
    const wanted = campaign.format === "postcard_4x6" ? 2 : 1;
    const ready = pages.length >= wanted && (await Promise.all(pages.map(lobImageIsReady))).every(Boolean);
    next = {
      ...proof,
      pageImages: pages,
      pdfUrl: r.pdfUrl,
      status: ready ? "ready" : "rendering",
      error: null,
      renderedAt: ready ? (proof.renderedAt ?? new Date().toISOString()) : null,
    };
  } catch (err) {
    next = { ...proof, status: "failed", error: err instanceof LobError ? err.message : "Could not read the proof from Lob." };
  }
  await campaignsCol().doc(campaign.id).update({ proof: next, updatedAt: FieldValue.serverTimestamp() });
  return next;
}

export function buildApproval(input: {
  proof: MailProof;
  uid: string;
  email: string | null;
}): MailProofApproval {
  return {
    fingerprint: input.proof.fingerprint,
    lobProofId: input.proof.lobId,
    approvedByUid: input.uid,
    approvedByEmail: input.email,
    approvedAt: new Date().toISOString(),
  };
}
