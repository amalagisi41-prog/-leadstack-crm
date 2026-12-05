import "server-only";

import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebase/admin";
import { publishCallbackDetailed } from "@/lib/automations/qstash";
import { loadLobSecrets } from "@/lib/comms/sub-account-secrets";
import type { SubAccountDoc } from "@/types";
import type {
  DirectMailRateCard,
  LobEnvironment,
  MailAddress,
  MailCampaignDoc,
  MailCostEstimate,
  MailPieceDoc,
} from "@/types/direct-mail";
import { parseUsAddress, suppressionKey } from "./address";
import { checkCaps, usageBuckets, type CapCheck } from "./caps";
import { computeVariance, estimateCampaignCost } from "./cost";
import { createLobPiece, LobError, verifyUsAddress } from "./lob-client";
import { MAIL_TEMPLATES, missingRequired, type MailMergeVars } from "./templates";
import { screenMailCopy } from "./screen";
import { mintPieceToken } from "./tokens";

/** Pilot-scale ceiling per campaign (the Lob Developer cap is far lower). */
export const MAX_RECIPIENTS = 2000;

export const campaignsCol = (db: Firestore = getAdminDb()) => db.collection("mailCampaigns");
const usageRef = (subAccountId: string) =>
  getAdminDb().doc(`subAccounts/${subAccountId}/counters/directMailUsage`);
export const suppressionCol = (subAccountId: string) =>
  getAdminDb().collection(`subAccounts/${subAccountId}/mailSuppression`);

/** `DM-YYYY-NNNN`, per workspace, issued atomically (same shape as quotes). */
export async function issueCampaignCode(subAccountId: string, now = new Date()): Promise<string> {
  const db = getAdminDb();
  const ref = db.doc(`subAccounts/${subAccountId}/counters/mailCampaignNumbers`);
  const year = now.getUTCFullYear();
  const seq = await db.runTransaction(async (tx) => {
    const d = (await tx.get(ref)).data() as { year?: number; seq?: number } | undefined;
    const next = d?.year === year ? (d.seq ?? 0) + 1 : 1;
    tx.set(ref, { year, seq: next, updatedAt: FieldValue.serverTimestamp() });
    return next;
  });
  return `DM-${year}-${String(seq).padStart(4, "0")}`;
}

// ---------------------------------------------------------------------------
// Merge fields
// ---------------------------------------------------------------------------

export async function loadWorkspaceIdentity(subAccountId: string): Promise<Partial<MailMergeVars>> {
  const bp = (await getAdminDb().doc(`subAccounts/${subAccountId}/businessProfile/main`).get()).data() ?? {};
  const s = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  return {
    agent_name: s(bp.agentName),
    brokerage: s(bp.brokerage),
    agent_phone: s(bp.phone),
    agent_website: s(bp.website),
    brokerage_disclosure: s(bp.brokerageDisclosure),
  };
}

export function campaignVars(
  campaign: Pick<MailCampaignDoc, "property" | "offerLine">,
  identity: Partial<MailMergeVars>,
  recipientName: string,
): MailMergeVars {
  return {
    recipient_name: recipientName || "Neighbor",
    property_address: campaign.property?.address ?? "",
    sold_price: campaign.property?.soldPrice ?? "",
    photo_url: campaign.property?.photoUrl ?? "",
    agent_name: identity.agent_name ?? "",
    brokerage: identity.brokerage ?? "",
    agent_phone: identity.agent_phone ?? "",
    agent_website: identity.agent_website ?? "",
    offer_line: campaign.offerLine ?? "",
    brokerage_disclosure: identity.brokerage_disclosure ?? "",
  };
}

// ---------------------------------------------------------------------------
// Audience
// ---------------------------------------------------------------------------

export interface Recipient {
  contactId: string;
  name: string;
  to: MailAddress | null;
  skippedReason: string | null;
}

export async function resolveAudience(
  subAccountId: string,
  audience: MailCampaignDoc["audience"],
): Promise<{ recipients: Recipient[]; truncated: boolean }> {
  const db = getAdminDb();
  let docs: FirebaseFirestore.QueryDocumentSnapshot[] = [];
  if (audience.kind === "contacts") {
    const ids = (audience.contactIds ?? []).slice(0, MAX_RECIPIENTS);
    const snaps = ids.length ? await db.getAll(...ids.map((id) => db.doc(`contacts/${id}`))) : [];
    docs = snaps.filter((s) => s.exists && s.data()?.subAccountId === subAccountId) as FirebaseFirestore.QueryDocumentSnapshot[];
  } else {
    let q: FirebaseFirestore.Query = db.collection("contacts").where("subAccountId", "==", subAccountId);
    if (audience.kind === "tag" && audience.tag) q = q.where("tags", "array-contains", audience.tag);
    docs = (await q.limit(MAX_RECIPIENTS + 1).get()).docs;
  }
  const truncated = docs.length > MAX_RECIPIENTS;
  docs = docs.slice(0, MAX_RECIPIENTS);

  const suppressed = new Set((await suppressionCol(subAccountId).select().get()).docs.map((d) => d.id));

  const recipients: Recipient[] = docs
    .filter((d) => d.data().isSample !== true)
    .map((d) => {
      const c = d.data();
      const name = String(c.name ?? "").trim();
      if (c.mailOptedOut === true) return { contactId: d.id, name, to: null, skippedReason: "Opted out of mail" };
      const parsed = parseUsAddress(String(c.address ?? ""));
      if (!parsed.ok) return { contactId: d.id, name, to: null, skippedReason: parsed.reason };
      if (suppressed.has(suppressionKey(parsed.address))) {
        return { contactId: d.id, name, to: null, skippedReason: "On the do-not-mail list" };
      }
      return { contactId: d.id, name, to: { name: name || "Current Resident", ...parsed.address }, skippedReason: null };
    });
  return { recipients, truncated };
}

// ---------------------------------------------------------------------------
// Review (estimate + every pre-flight check, in one place)
// ---------------------------------------------------------------------------

export interface CampaignReview {
  sendable: number;
  skipped: Array<{ contactId: string; name: string; reason: string }>;
  truncated: boolean;
  estimate: MailCostEstimate | null;
  estimateError: string | null;
  cap: CapCheck;
  usage: { sentThisMonth: number; sentThisYear: number; verificationsThisMonth: number };
  fairHousing: { blocked: boolean; matchedPhrases: string[] };
  missingFields: string[];
  senderMissing: boolean;
  blockers: string[];
}

export async function readUsage(subAccountId: string, now = new Date()) {
  const d = (await usageRef(subAccountId).get()).data() ?? {};
  const { month, year } = usageBuckets(now);
  const n = (m: unknown, k: string) => Number((m as Record<string, number> | undefined)?.[k] ?? 0) || 0;
  return {
    sentThisMonth: n(d.months, month),
    sentThisYear: n(d.years, year),
    verificationsThisMonth: n(d.avMonths, month),
  };
}

export async function reviewCampaign(input: {
  sub: SubAccountDoc;
  subAccountId: string;
  campaign: MailCampaignDoc;
  card: DirectMailRateCard | null;
}): Promise<CampaignReview & { recipients: Recipient[] }> {
  const { sub, subAccountId, campaign, card } = input;
  const template = MAIL_TEMPLATES[campaign.templateKey];
  const identity = await loadWorkspaceIdentity(subAccountId);
  const sampleVars = campaignVars(campaign, identity, "Pat Example");
  const { recipients, truncated } = await resolveAudience(subAccountId, campaign.audience);
  const sendable = recipients.filter((r) => !r.skippedReason);
  const usage = await readUsage(subAccountId);
  const tier = sub.directMailConfig?.tier ?? "developer";

  let estimate: MailCostEstimate | null = null;
  let estimateError: string | null = null;
  if (!card) {
    estimateError = "No Lob rate card is saved yet. Your agency owner can add Lob's current prices under Agency → Settings → Direct Mail rate card.";
  } else {
    const r = estimateCampaignCost({
      card,
      tier,
      format: template.format,
      quantity: sendable.length,
      verifications: sendable.length,
      verificationsUsedThisMonth: usage.verificationsThisMonth,
    });
    if (r.ok) estimate = r.estimate;
    else estimateError = r.error;
  }
  const rates = card?.tiers[tier];
  const cap: CapCheck = rates
    ? checkCaps(rates, usage, sendable.length)
    : { level: "ok", message: null };

  const fairHousing = screenMailCopy(template, sampleVars);
  const missingFields = missingRequired(template, sampleVars);
  const senderMissing = !sub.directMailConfig?.sender;

  const blockers: string[] = [];
  if (!sub.directMailConfig?.connected) blockers.push("Connect your Lob account first.");
  if (senderMissing) blockers.push("Add your return address in Direct Mail settings.");
  if (sendable.length === 0) blockers.push("No recipients with a usable mailing address.");
  if (estimateError) blockers.push(estimateError);
  if (cap.level === "block") blockers.push(cap.message);
  if (fairHousing.blocked) {
    blockers.push(`Fair Housing screen flagged: ${fairHousing.matchedPhrases.join(", ")}. Rewrite that copy before sending.`);
  }
  if (missingFields.length) blockers.push(`Fill in: ${missingFields.join(", ").replace(/_/g, " ")}.`);
  try {
    new URL(campaign.landingUrl);
  } catch {
    blockers.push("Add a valid landing page URL for the QR code.");
  }

  return {
    recipients,
    sendable: sendable.length,
    skipped: recipients
      .filter((r) => r.skippedReason)
      .map((r) => ({ contactId: r.contactId, name: r.name, reason: r.skippedReason! })),
    truncated,
    estimate,
    estimateError,
    cap,
    usage,
    fairHousing,
    missingFields,
    senderMissing,
    blockers,
  };
}

// ---------------------------------------------------------------------------
// Submit → per-piece fan-out
// ---------------------------------------------------------------------------

export async function queueCampaignPieces(input: {
  subAccountId: string;
  campaign: MailCampaignDoc;
  recipients: Recipient[];
  environment: LobEnvironment;
}): Promise<{ queued: number; skipped: number; publishFailures: number; queueError: string | null }> {
  const { subAccountId, campaign, recipients, environment } = input;
  const db = getAdminDb();
  const campaignRef = campaignsCol(db).doc(campaign.id);
  let queued = 0;
  let skipped = 0;

  for (let i = 0; i < recipients.length; i += 400) {
    const batch = db.batch();
    for (const r of recipients.slice(i, i + 400)) {
      const token = mintPieceToken(subAccountId, campaign.id, r.contactId) ?? "";
      const piece: MailPieceDoc = {
        contactId: r.contactId,
        subAccountId,
        campaignId: campaign.id,
        recipientName: r.name,
        to: r.to,
        status: r.skippedReason ? "skipped" : "queued",
        skippedReason: r.skippedReason,
        lobId: null,
        lobEnvironment: environment,
        ledgerPrice: null,
        qrToken: token,
        scans: 0,
        events: [],
        error: null,
        updatedAt: FieldValue.serverTimestamp(),
      };
      batch.set(campaignRef.collection("pieces").doc(r.contactId), piece);
      if (r.skippedReason) skipped++;
      else queued++;
    }
    await batch.commit();
  }

  const sendable = recipients.filter((r) => !r.skippedReason).map((r) => r.contactId);
  const { publishFailures, firstReason } = await publishPieces({
    subAccountId,
    campaignId: campaign.id,
    contactIds: sendable,
  });
  return { queued, skipped, publishFailures, queueError: firstReason };
}

/** The message stored on a piece that never reached the queue. */
export function queueFailureMessage(reason: string): string {
  return `Could not queue this piece: ${reason} Nothing was sent to Lob.`;
}

const LEGACY_QUEUE_FAILURE = "Could not queue this piece.";

/** Whether a piece failed before reaching our queue (and so before Lob). */
export function isQueueFailure(piece: Pick<MailPieceDoc, "status" | "lobId" | "error" | "queueFailed">): boolean {
  if (piece.status !== "failed" || piece.lobId) return false;
  return piece.queueFailed === true || (piece.error ?? "").startsWith(LEGACY_QUEUE_FAILURE);
}

/**
 * Hands each piece to QStash for /api/direct-mail/step. A piece that can't be
 * queued is marked failed with the REAL reason (sanitized) and flagged
 * `queueFailed` so it can be retried. `attempt` makes the dedup id unique per
 * retry; the step itself is idempotent and the Lob create call carries a
 * stable Idempotency-Key, so a retry can never print twice.
 */
export async function publishPieces(input: {
  subAccountId: string;
  campaignId: string;
  contactIds: string[];
  attempt?: string;
}): Promise<{ published: number; publishFailures: number; firstReason: string | null }> {
  const { subAccountId, campaignId, contactIds, attempt } = input;
  const campaignRef = campaignsCol(getAdminDb()).doc(campaignId);
  let publishFailures = 0;
  let published = 0;
  let firstReason: string | null = null;
  let n = 0;
  for (const contactId of contactIds) {
    // Stagger ~2/sec — well inside Lob's rate limits.
    const res = await publishCallbackDetailed({
      pathname: "/api/direct-mail/step",
      body: { campaignId, contactId, subAccountId },
      delaySeconds: Math.floor(n / 2),
      deduplicationId: attempt ? `dm_${campaignId}_${contactId}_${attempt}` : `dm_${campaignId}_${contactId}`,
    });
    n++;
    if (res.ok) {
      published++;
      continue;
    }
    publishFailures++;
    firstReason ??= res.reason;
    await campaignRef.collection("pieces").doc(contactId).update({
      status: "failed",
      queueFailed: true,
      error: queueFailureMessage(res.reason),
      updatedAt: FieldValue.serverTimestamp(),
    });
  }
  return { published, publishFailures, firstReason };
}

/**
 * Re-queues every piece of a campaign that failed BEFORE reaching Lob. Pieces
 * that reached Lob (or were skipped) are never touched. Returns null when the
 * campaign has nothing to retry.
 */
export async function retryQueueFailures(input: {
  subAccountId: string;
  campaignId: string;
}): Promise<{ retried: number; published: number; publishFailures: number; firstReason: string | null } | null> {
  const { subAccountId, campaignId } = input;
  const db = getAdminDb();
  const campaignRef = campaignsCol(db).doc(campaignId);
  const snap = await campaignRef.collection("pieces").where("status", "==", "failed").get();
  const retryable = snap.docs.filter((d) => isQueueFailure(d.data() as MailPieceDoc)).map((d) => d.id);
  if (retryable.length === 0) return null;

  // Back to "queued" first: the step only sends pieces that are queued.
  for (let i = 0; i < retryable.length; i += 400) {
    const batch = db.batch();
    for (const id of retryable.slice(i, i + 400)) {
      batch.update(campaignRef.collection("pieces").doc(id), {
        status: "queued",
        queueFailed: false,
        error: null,
        updatedAt: FieldValue.serverTimestamp(),
      });
    }
    await batch.commit();
  }

  const result = await publishPieces({
    subAccountId,
    campaignId,
    contactIds: retryable,
    attempt: `r${Date.now()}`,
  });

  const fresh = (await campaignRef.get()).data() as MailCampaignDoc;
  const queuedNow = Math.max(0, (fresh.totals?.queued ?? 0) + result.published);
  const failedNow = Math.max(0, (fresh.totals?.failed ?? 0) - result.published);
  const anyOk = queuedNow + (fresh.totals?.submitted ?? 0) > 0;
  await campaignRef.update({
    "totals.queued": queuedNow,
    "totals.failed": failedNow,
    status: failedNow === 0 ? "submitted" : anyOk ? "partially_failed" : "failed",
    updatedAt: FieldValue.serverTimestamp(),
  });
  return { retried: retryable.length, ...result };
}

/** Adds a charge to the campaign ledger and recomputes the variance. */
async function addToLedger(campaignRef: FirebaseFirestore.DocumentReference, amount: number): Promise<void> {
  await getAdminDb().runTransaction(async (tx) => {
    const fresh = (await tx.get(campaignRef)).data() as MailCampaignDoc;
    const ledgerTotal = Math.round(((fresh.ledgerTotal ?? 0) + amount) * 100) / 100;
    tx.update(campaignRef, {
      ledgerTotal,
      variance: computeVariance(ledgerTotal, fresh.confirmedTotal),
      updatedAt: FieldValue.serverTimestamp(),
    });
  });
}

/**
 * Sends ONE piece to the workspace's own Lob account. Idempotent: a piece
 * that is no longer `queued` is left alone, and the Lob create call carries a
 * stable Idempotency-Key so a retry can never print twice.
 */
export async function sendOnePiece(input: {
  subAccountId: string;
  campaignId: string;
  contactId: string;
}): Promise<{ outcome: "sent" | "skipped" | "failed" | "noop"; detail?: string }> {
  const { subAccountId, campaignId, contactId } = input;
  const db = getAdminDb();
  const campaignRef = campaignsCol(db).doc(campaignId);
  const pieceRef = campaignRef.collection("pieces").doc(contactId);

  const [cSnap, pSnap, subSnap] = await Promise.all([
    campaignRef.get(),
    pieceRef.get(),
    db.doc(`subAccounts/${subAccountId}`).get(),
  ]);
  const campaign = cSnap.data() as MailCampaignDoc | undefined;
  const piece = pSnap.data() as MailPieceDoc | undefined;
  const sub = subSnap.data() as SubAccountDoc | undefined;
  if (!campaign || !piece || !sub || campaign.subAccountId !== subAccountId) return { outcome: "noop" };
  if (piece.status !== "queued") return { outcome: "noop" };

  const env = campaign.environment ?? "test";
  const fail = async (status: "failed" | "skipped", msg: string, field: "error" | "skippedReason" = "error") => {
    await pieceRef.update({
      status,
      [field]: msg,
      events: FieldValue.arrayUnion({ status, lobEventType: null, at: new Date().toISOString(), detail: msg }),
      updatedAt: FieldValue.serverTimestamp(),
    });
    await campaignRef.update({
      [`totals.${status === "failed" ? "failed" : "skipped"}`]: FieldValue.increment(1),
      "totals.queued": FieldValue.increment(-1),
      updatedAt: FieldValue.serverTimestamp(),
    });
    return { outcome: status === "failed" ? ("failed" as const) : ("skipped" as const), detail: msg };
  };

  if (sub.directMailEnabledByAgency !== true) return fail("failed", "Direct Mail was turned off before this piece was sent.");
  const secrets = await loadLobSecrets(subAccountId);
  const apiKey = env === "live" ? secrets.liveApiKey : secrets.testApiKey;
  const sender = sub.directMailConfig?.sender;
  if (!apiKey) return fail("failed", `No Lob ${env} key is connected.`);
  if (!sender || !piece.to) return fail("failed", "Missing return or recipient address.");

  // Re-check suppression at send time — the list can change mid-campaign.
  const supp = await suppressionCol(subAccountId).doc(suppressionKey(piece.to)).get();
  if (supp.exists) return fail("skipped", "On the do-not-mail list", "skippedReason");

  // Address verification (live only — test keys never bill or mail). Each
  // verification past the month's included allowance is a ledger charge,
  // recorded whether or not the address turns out deliverable.
  if (env === "live") {
    try {
      const v = await verifyUsAddress(apiKey, piece.to);
      const { month } = usageBuckets(new Date());
      const usedBefore = await db.runTransaction(async (tx) => {
        const d = (await tx.get(usageRef(subAccountId))).data() ?? {};
        const before = Number((d.avMonths as Record<string, number> | undefined)?.[month] ?? 0) || 0;
        tx.set(usageRef(subAccountId), { avMonths: { [month]: before + 1 } }, { merge: true });
        return before;
      });
      const est = campaign.estimate;
      if (est && usedBefore >= est.avIncludedPerMonth && est.avOveragePerRequest > 0) {
        await addToLedger(campaignRef, est.avOveragePerRequest);
      }
      if (!v.deliverable) return fail("skipped", `Lob says this address is ${v.deliverability.replace(/_/g, " ")}.`, "skippedReason");
    } catch (err) {
      return fail("failed", err instanceof LobError ? `Address check failed: ${err.message}` : "Address check failed.");
    }
  }

  const template = MAIL_TEMPLATES[campaign.templateKey];
  const identity = await loadWorkspaceIdentity(subAccountId);
  const vars = campaignVars(campaign, identity, piece.recipientName);
  const base = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") ?? "";
  const qrUrl = `${base}/dm/${piece.qrToken}`;

  try {
    const res = await createLobPiece(apiKey, {
      format: template.format,
      to: piece.to,
      from: sender,
      front: template.front,
      back: template.back,
      file: template.file,
      mergeVariables: { ...vars },
      qrRedirectUrl: qrUrl,
      description: `${campaign.code} ${campaign.name}`,
      metadata: { agentstack_campaign: campaign.id, agentstack_contact: contactId },
      idempotencyKey: `${campaign.id}_${contactId}`,
    });
    const price = campaign.estimate?.pieceRate ?? null;
    await pieceRef.update({
      status: "submitted",
      lobId: res.id,
      ledgerPrice: env === "live" ? price : 0,
      events: FieldValue.arrayUnion({ status: "submitted", lobEventType: null, at: new Date().toISOString() }),
      updatedAt: FieldValue.serverTimestamp(),
    });
    await campaignRef.update({
      "totals.submitted": FieldValue.increment(1),
      "totals.queued": FieldValue.increment(-1),
      updatedAt: FieldValue.serverTimestamp(),
    });
    if (env === "live" && price) await addToLedger(campaignRef, price);
    if (env === "live") {
      const { month, year } = usageBuckets(new Date());
      await usageRef(subAccountId).set(
        { months: { [month]: FieldValue.increment(1) }, years: { [year]: FieldValue.increment(1) } },
        { merge: true },
      );
    }
    return { outcome: "sent" };
  } catch (err) {
    return fail("failed", err instanceof LobError ? `Lob rejected this piece: ${err.message}` : "Lob rejected this piece.");
  }
}
