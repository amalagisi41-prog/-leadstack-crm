import "server-only";

import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { campaignsCol } from "@/lib/direct-mail/campaigns-service";
import { buildApproval, currentFingerprint } from "@/lib/direct-mail/proof";
import { dmAccess, loadCampaign } from "@/lib/direct-mail/route-helpers";

type Ctx = { params: Promise<{ id: string; campaignId: string }> };

/**
 * POST { lobProofId } — the user approves the rendered proof they are looking
 * at. Refused unless that proof is fully rendered AND still matches the
 * current design; records who approved and when on the campaign.
 */
export async function POST(request: Request, ctx: Ctx) {
  const access = await dmAccess(request, ctx, { admin: true });
  if (access instanceof NextResponse) return access;
  const { campaignId } = await ctx.params;
  const campaign = await loadCampaign(access.subAccountId, campaignId);
  if (campaign instanceof NextResponse) return campaign;
  if (campaign.status !== "draft") {
    return NextResponse.json({ error: "This campaign has already been submitted." }, { status: 409 });
  }
  const body = (await request.json().catch(() => ({}))) as { lobProofId?: unknown };
  const proof = campaign.proof ?? null;
  const { fingerprint } = await currentFingerprint(access.subAccountId, access.sub, campaign);
  if (!proof || proof.status !== "ready") {
    return NextResponse.json({ error: "There's no rendered proof to approve yet." }, { status: 409 });
  }
  if (proof.fingerprint !== fingerprint) {
    return NextResponse.json({ error: "The design changed since this proof was rendered. Render a new proof first." }, { status: 409 });
  }
  if (body.lobProofId !== proof.lobId) {
    return NextResponse.json({ error: "That isn't the current proof. Reload and approve again." }, { status: 409 });
  }
  const approval = buildApproval({ proof, uid: access.uid, email: access.email });
  await campaignsCol().doc(campaignId).update({ proofApproval: approval, updatedAt: FieldValue.serverTimestamp() });
  return NextResponse.json({ ok: true, approval });
}
