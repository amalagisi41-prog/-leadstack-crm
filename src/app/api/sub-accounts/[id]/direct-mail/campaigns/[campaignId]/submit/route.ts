import "server-only";

import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebase/admin";
import { loadLobSecrets } from "@/lib/comms/sub-account-secrets";
import { campaignsCol, queueCampaignPieces, reviewCampaign } from "@/lib/direct-mail/campaigns-service";
import { directMailIsLive, loadRateCard } from "@/lib/direct-mail/gate";
import { totalsMatch } from "@/lib/direct-mail/cost";
import { dmAccess, loadCampaign } from "@/lib/direct-mail/route-helpers";
import { currentFingerprint, proofGate } from "@/lib/direct-mail/proof";
import type { LobEnvironment, MailCampaignDoc } from "@/types/direct-mail";

type Ctx = { params: Promise<{ id: string; campaignId: string }> };

/**
 * POST { environment: "test" | "live", confirmedTotal: number }
 *
 * Nothing sends without the customer's explicit confirmation of the total the
 * server computes RIGHT NOW (re-run here, so a stale screen can't confirm an
 * old number). Live sends additionally require, while pilot-gated, the agency
 * owner's approval of that same exact total. Test sends confirm 0 — Lob
 * never prints, mails, or charges Test pieces.
 */
export async function POST(request: Request, ctx: Ctx) {
  const access = await dmAccess(request, ctx, { admin: true });
  if (access instanceof NextResponse) return access;
  const { campaignId } = await ctx.params;
  const campaign = await loadCampaign(access.subAccountId, campaignId);
  if (campaign instanceof NextResponse) return campaign;

  const body = (await request.json().catch(() => ({}))) as { environment?: unknown; confirmedTotal?: unknown };
  const environment = body.environment as LobEnvironment;
  if (environment !== "test" && environment !== "live") {
    return NextResponse.json({ error: "Choose Test or Live." }, { status: 400 });
  }

  // Proof gate first (it names a step the user can take now): a Live send needs an approved, rendered proof of exactly this
  // design. Test sends are exempt (they never print).
  if (environment === "live") {
    const { fingerprint } = await currentFingerprint(access.subAccountId, access.sub, campaign);
    const gate = proofGate(campaign, fingerprint);
    if (!gate.approved) {
      return NextResponse.json({ error: gate.reason, code: "proof_not_approved" }, { status: 409 });
    }
  }

  const secrets = await loadLobSecrets(access.subAccountId);
  if (environment === "live" && !secrets.liveApiKey) {
    return NextResponse.json({ error: "Add your Lob Live key before a live send." }, { status: 400 });
  }
  if (environment === "test" && !secrets.testApiKey) {
    return NextResponse.json({ error: "Add your Lob Test key first." }, { status: 400 });
  }

  const review = await reviewCampaign({
    sub: access.sub,
    subAccountId: access.subAccountId,
    campaign,
    card: await loadRateCard(access.sub.agencyId),
  });
  if (review.blockers.length || !review.estimate) {
    return NextResponse.json({ error: review.blockers[0] ?? "This campaign isn't ready to send.", blockers: review.blockers }, { status: 422 });
  }

  const chargedTotal = environment === "live" ? review.estimate.total : 0;
  if (typeof body.confirmedTotal !== "number" || !totalsMatch(body.confirmedTotal, chargedTotal)) {
    return NextResponse.json(
      { error: "The total changed since you reviewed it. Review the new total and confirm again.", estimate: review.estimate },
      { status: 409 },
    );
  }
  if (environment === "live" && !directMailIsLive()) {
    if (campaign.operatorApprovedTotal === null || !totalsMatch(campaign.operatorApprovedTotal, chargedTotal)) {
      return NextResponse.json(
        { error: "Pilot rule: a live send needs the agency owner's approval of this exact total first." },
        { status: 403 },
      );
    }
  }

  // Claim the draft atomically so a double-click can't submit twice.
  const ref = campaignsCol().doc(campaignId);
  const claimed = await getAdminDb().runTransaction(async (tx) => {
    const fresh = (await tx.get(ref)).data() as MailCampaignDoc | undefined;
    if (!fresh || fresh.status !== "draft") return false;
    tx.update(ref, {
      status: "submitting",
      environment,
      estimate: review.estimate,
      confirmedTotal: chargedTotal,
      confirmedAt: FieldValue.serverTimestamp(),
      confirmedByUid: access.uid,
      ledgerTotal: 0,
      variance: null,
      "totals.audience": review.recipients.length,
      "totals.queued": review.sendable,
      "totals.skipped": review.skipped.length,
      updatedAt: FieldValue.serverTimestamp(),
    });
    return true;
  });
  if (!claimed) return NextResponse.json({ error: "Already submitted." }, { status: 409 });

  const result = await queueCampaignPieces({
    subAccountId: access.subAccountId,
    campaign: { ...campaign, environment },
    recipients: review.recipients,
    environment,
  });
  await ref.update({
    status: result.publishFailures === result.queued ? "failed" : result.publishFailures ? "partially_failed" : "submitted",
    "totals.queued": FieldValue.increment(-result.publishFailures),
    "totals.failed": FieldValue.increment(result.publishFailures),
    submittedAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });
  return NextResponse.json({ ok: true, ...result, queueError: result.queueError, warning: review.cap.level === "warn" ? review.cap.message : null });
}
