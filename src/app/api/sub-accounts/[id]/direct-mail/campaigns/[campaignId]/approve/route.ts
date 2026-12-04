import "server-only";

import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { campaignsCol } from "@/lib/direct-mail/campaigns-service";
import { directMailIsLive } from "@/lib/direct-mail/gate";
import { dmAccess, loadCampaign } from "@/lib/direct-mail/route-helpers";
import { totalsMatch } from "@/lib/direct-mail/cost";

type Ctx = { params: Promise<{ id: string; campaignId: string }> };

/**
 * POST { total } — PILOT ONLY: the operator (agency owner) approves the exact
 * live total of one send. While Direct Mail is pilot-gated, no real (Live)
 * submission happens without this. The approval binds to the current
 * estimate: any later edit to the draft clears it.
 */
export async function POST(request: Request, ctx: Ctx) {
  const access = await dmAccess(request, ctx, { admin: true });
  if (access instanceof NextResponse) return access;
  if (!access.isAgencyOwner) {
    return NextResponse.json({ error: "Only the agency owner can approve a pilot send." }, { status: 403 });
  }
  if (directMailIsLive()) {
    return NextResponse.json({ error: "Pilot approval isn't needed once Direct Mail is live." }, { status: 409 });
  }
  const { campaignId } = await ctx.params;
  const campaign = await loadCampaign(access.subAccountId, campaignId);
  if (campaign instanceof NextResponse) return campaign;
  if (campaign.status !== "draft" || !campaign.estimate) {
    return NextResponse.json({ error: "Review the campaign first so there's a total to approve." }, { status: 409 });
  }
  const body = (await request.json().catch(() => ({}))) as { total?: unknown };
  if (typeof body.total !== "number" || !totalsMatch(body.total, campaign.estimate.total)) {
    return NextResponse.json({ error: "That total no longer matches the current estimate. Re-review and approve again." }, { status: 409 });
  }
  await campaignsCol().doc(campaignId).update({
    operatorApprovedTotal: campaign.estimate.total,
    operatorApprovedByUid: access.uid,
    operatorApprovedAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });
  return NextResponse.json({ ok: true });
}
