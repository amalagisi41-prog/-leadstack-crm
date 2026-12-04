import "server-only";

import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebase/admin";
import { campaignsCol, campaignVars, loadWorkspaceIdentity } from "@/lib/direct-mail/campaigns-service";
import { dmAccess, loadCampaign, parseDraftFields, serialize } from "@/lib/direct-mail/route-helpers";
import type { MailPieceDoc } from "@/types/direct-mail";

type Ctx = { params: Promise<{ id: string; campaignId: string }> };

/**
 * GET — the campaign, its pieces (the ledger), the merge values for the
 * proof, and attribution: contacts in THIS workspace whose captured
 * `attribution.utm_campaign` is this campaign's code (set by the QR hop).
 */
export async function GET(request: Request, ctx: Ctx) {
  const access = await dmAccess(request, ctx);
  if (access instanceof NextResponse) return access;
  const { campaignId } = await ctx.params;
  const campaign = await loadCampaign(access.subAccountId, campaignId);
  if (campaign instanceof NextResponse) return campaign;

  const [piecesSnap, respondersSnap, identity] = await Promise.all([
    campaignsCol().doc(campaignId).collection("pieces").limit(2000).get(),
    getAdminDb()
      .collection("contacts")
      .where("subAccountId", "==", access.subAccountId)
      .where("attribution.utm_campaign", "==", campaign.code)
      .limit(500)
      .get(),
    loadWorkspaceIdentity(access.subAccountId),
  ]);

  const pieces = piecesSnap.docs.map((d) => {
    const p = d.data() as MailPieceDoc;
    // Never send the QR token to the browser: it is a scan credential.
    const { qrToken: _omit, updatedAt: _u, ...rest } = p;
    void _omit;
    void _u;
    return rest;
  });
  const responses = respondersSnap.docs.map((d) => ({
    contactId: d.id,
    name: String(d.data().name ?? ""),
    source: String(d.data().source ?? ""),
  }));

  return NextResponse.json({
    campaign: serialize(campaign),
    pieces,
    responses,
    previewVars: campaignVars(campaign, identity, "Pat Example"),
  });
}

/** PATCH — edit a draft. Anything already submitted is read-only. */
export async function PATCH(request: Request, ctx: Ctx) {
  const access = await dmAccess(request, ctx, { admin: true });
  if (access instanceof NextResponse) return access;
  const { campaignId } = await ctx.params;
  const campaign = await loadCampaign(access.subAccountId, campaignId);
  if (campaign instanceof NextResponse) return campaign;
  if (campaign.status !== "draft") {
    return NextResponse.json({ error: "This campaign was already submitted and can't be edited." }, { status: 409 });
  }
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const parsed = parseDraftFields(body);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  // Any edit invalidates a previous estimate, confirmation, or approval.
  await campaignsCol()
    .doc(campaignId)
    .update({
      ...parsed.fields,
      estimate: null,
      confirmedTotal: null,
      operatorApprovedTotal: null,
      updatedAt: FieldValue.serverTimestamp(),
    });
  return NextResponse.json({ ok: true });
}

/** DELETE — drafts only. Submitted campaigns are the ledger and are kept. */
export async function DELETE(request: Request, ctx: Ctx) {
  const access = await dmAccess(request, ctx, { admin: true });
  if (access instanceof NextResponse) return access;
  const { campaignId } = await ctx.params;
  const campaign = await loadCampaign(access.subAccountId, campaignId);
  if (campaign instanceof NextResponse) return campaign;
  if (campaign.status !== "draft") {
    return NextResponse.json({ error: "Submitted campaigns are kept as your mail ledger." }, { status: 409 });
  }
  await campaignsCol().doc(campaignId).delete();
  return NextResponse.json({ ok: true });
}
