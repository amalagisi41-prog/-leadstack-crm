import "server-only";

import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { campaignsCol, issueCampaignCode } from "@/lib/direct-mail/campaigns-service";
import { dmAccess, parseDraftFields, serialize, tsMillis } from "@/lib/direct-mail/route-helpers";
import type { MailCampaignDoc } from "@/types/direct-mail";

type Ctx = { params: Promise<{ id: string }> };

/** GET — this workspace's mail campaigns, newest first. */
export async function GET(request: Request, ctx: Ctx) {
  const access = await dmAccess(request, ctx);
  if (access instanceof NextResponse) return access;
  const snap = await campaignsCol()
    .where("subAccountId", "==", access.subAccountId)
    .limit(200)
    .get();
  const campaigns = snap.docs
    .map((d) => d.data() as MailCampaignDoc)
    .sort((a, b) => tsMillis(b.createdAt) - tsMillis(a.createdAt));
  return NextResponse.json({ campaigns: campaigns.map(serialize) });
}

/** POST — create a draft (save-and-resume, like the A2P wizard). */
export async function POST(request: Request, ctx: Ctx) {
  const access = await dmAccess(request, ctx, { admin: true });
  if (access instanceof NextResponse) return access;
  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    /* empty body is fine */
  }
  const parsed = parseDraftFields({ templateKey: "just_sold_postcard", audience: { kind: "all" }, ...body });
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

  const ref = campaignsCol().doc();
  const code = await issueCampaignCode(access.subAccountId);
  const doc: MailCampaignDoc = {
    id: ref.id,
    agencyId: access.sub.agencyId,
    subAccountId: access.subAccountId,
    createdByUid: access.uid,
    code,
    name: "Untitled mail campaign",
    templateKey: "just_sold_postcard",
    format: "postcard_4x6",
    audience: { kind: "all" },
    property: null,
    offerLine: "",
    landingUrl: "",
    status: "draft",
    environment: null,
    estimate: null,
    confirmedTotal: null,
    confirmedAt: null,
    confirmedByUid: null,
    operatorApprovedTotal: null,
    ledgerTotal: 0,
    variance: null,
    totals: { audience: 0, queued: 0, submitted: 0, skipped: 0, failed: 0, delivered: 0, returned: 0, scans: 0 },
    submittedAt: null,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
    ...parsed.fields,
  };
  await ref.set(doc);
  return NextResponse.json({ ok: true, id: ref.id, code });
}
