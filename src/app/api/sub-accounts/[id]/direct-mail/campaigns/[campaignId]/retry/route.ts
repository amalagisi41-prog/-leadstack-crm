import "server-only";

import { NextResponse } from "next/server";
import { retryQueueFailures } from "@/lib/direct-mail/campaigns-service";
import { dmAccess, loadCampaign } from "@/lib/direct-mail/route-helpers";

type Ctx = { params: Promise<{ id: string; campaignId: string }> };

/**
 * POST — re-queues the pieces of a submitted campaign that failed BEFORE
 * reaching Lob (the queue hand-off failed). Pieces Lob accepted, or that were
 * skipped, are never touched. Safe to repeat: the step only sends queued
 * pieces, and the Lob create call carries a stable Idempotency-Key, so no
 * piece can print twice. The confirmed total is unchanged — it already
 * covered these pieces.
 */
export async function POST(request: Request, ctx: Ctx) {
  const access = await dmAccess(request, ctx, { admin: true });
  if (access instanceof NextResponse) return access;
  const { campaignId } = await ctx.params;
  const campaign = await loadCampaign(access.subAccountId, campaignId);
  if (campaign instanceof NextResponse) return campaign;
  if (campaign.status === "draft" || campaign.status === "submitting") {
    return NextResponse.json({ error: "This campaign hasn't been submitted yet." }, { status: 409 });
  }
  const result = await retryQueueFailures({ subAccountId: access.subAccountId, campaignId });
  if (!result) {
    return NextResponse.json({ error: "Nothing to retry — no pieces failed before reaching Lob." }, { status: 409 });
  }
  return NextResponse.json({ ok: true, ...result });
}
