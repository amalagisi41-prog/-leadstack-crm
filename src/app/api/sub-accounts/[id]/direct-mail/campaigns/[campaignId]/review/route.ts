import "server-only";

import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { campaignsCol, reviewCampaign } from "@/lib/direct-mail/campaigns-service";
import { loadRateCard } from "@/lib/direct-mail/gate";
import { dmAccess, loadCampaign } from "@/lib/direct-mail/route-helpers";

type Ctx = { params: Promise<{ id: string; campaignId: string }> };

/**
 * POST — the review step: recipients vs. skipped (with reasons), the
 * itemized estimate from the operator's rate card, the cap check, the Fair
 * Housing screen, and every blocker. Stores the estimate on the draft so the
 * submit step can require the customer to confirm exactly this total.
 */
export async function POST(request: Request, ctx: Ctx) {
  const access = await dmAccess(request, ctx, { admin: true });
  if (access instanceof NextResponse) return access;
  const { campaignId } = await ctx.params;
  const campaign = await loadCampaign(access.subAccountId, campaignId);
  if (campaign instanceof NextResponse) return campaign;
  if (campaign.status !== "draft") {
    return NextResponse.json({ error: "Already submitted." }, { status: 409 });
  }

  const review = await reviewCampaign({
    sub: access.sub,
    subAccountId: access.subAccountId,
    campaign,
    card: await loadRateCard(access.sub.agencyId),
  });
  await campaignsCol().doc(campaignId).update({
    estimate: review.estimate,
    "totals.audience": review.recipients.length,
    updatedAt: FieldValue.serverTimestamp(),
  });
  const { recipients: _r, ...rest } = review;
  void _r;
  return NextResponse.json({ review: rest });
}
