import "server-only";

import { NextResponse } from "next/server";
import { currentFingerprint, proofGate, ProofError, refreshProof, renderProof } from "@/lib/direct-mail/proof";
import { dmAccess, loadCampaign } from "@/lib/direct-mail/route-helpers";

type Ctx = { params: Promise<{ id: string; campaignId: string }> };

function fail(err: unknown) {
  if (err instanceof ProofError) return NextResponse.json({ error: err.message }, { status: err.status });
  throw err;
}

/**
 * GET — the campaign's proof and approval, refreshed from Lob (Lob re-signs
 * the image links on every read), plus whether the CURRENT design is
 * approved for a live send.
 */
export async function GET(request: Request, ctx: Ctx) {
  const access = await dmAccess(request, ctx);
  if (access instanceof NextResponse) return access;
  const { campaignId } = await ctx.params;
  const campaign = await loadCampaign(access.subAccountId, campaignId);
  if (campaign instanceof NextResponse) return campaign;
  const { fingerprint } = await currentFingerprint(access.subAccountId, access.sub, campaign);
  let proof = campaign.proof ?? null;
  if (proof) {
    try {
      proof = await refreshProof({ subAccountId: access.subAccountId, campaign });
    } catch (err) {
      if (!(err instanceof ProofError)) throw err;
    }
  }
  return NextResponse.json({
    proof,
    approval: campaign.proofApproval ?? null,
    fingerprint,
    gate: proofGate({ proof, proofApproval: campaign.proofApproval ?? null }, fingerprint),
  });
}

/** POST — render Lob's proof of the current design (Test environment: nothing is printed or charged). */
export async function POST(request: Request, ctx: Ctx) {
  const access = await dmAccess(request, ctx, { admin: true });
  if (access instanceof NextResponse) return access;
  const { campaignId } = await ctx.params;
  const campaign = await loadCampaign(access.subAccountId, campaignId);
  if (campaign instanceof NextResponse) return campaign;
  if (campaign.status !== "draft") {
    return NextResponse.json({ error: "Proofs are rendered before a campaign is submitted." }, { status: 409 });
  }
  try {
    const proof = await renderProof({ subAccountId: access.subAccountId, sub: access.sub, campaign });
    const { fingerprint } = await currentFingerprint(access.subAccountId, access.sub, campaign);
    return NextResponse.json({
      proof,
      approval: campaign.proofApproval ?? null,
      fingerprint,
      gate: proofGate({ proof, proofApproval: campaign.proofApproval ?? null }, fingerprint),
    });
  } catch (err) {
    return fail(err);
  }
}
