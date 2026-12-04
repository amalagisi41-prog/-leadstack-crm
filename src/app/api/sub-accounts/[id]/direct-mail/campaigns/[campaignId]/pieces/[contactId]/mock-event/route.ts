import "server-only";

import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { campaignsCol } from "@/lib/direct-mail/campaigns-service";
import { dmAccess, loadCampaign } from "@/lib/direct-mail/route-helpers";
import { applyLobEvent } from "@/lib/direct-mail/webhook-handler";
import type { MailPieceDoc } from "@/types/direct-mail";

type Ctx = { params: Promise<{ id: string; campaignId: string; contactId: string }> };

const ALLOWED = new Set(["in_transit", "in_local_area", "processed_for_delivery", "delivered", "returned_to_sender"]);

/**
 * POST { event: "in_transit" | ... } — TEST ENVIRONMENT ONLY, agency owner
 * only. Lob's Test environment cannot subscribe to USPS tracking events, so
 * the tracking half of the timeline can only be demonstrated with mock
 * events. This feeds a synthetic Lob event through the exact same handler as
 * the real webhook and records it with `mock: true`, shown as MOCK in the UI.
 * It refuses Live pieces outright — a real piece's status only ever comes
 * from Lob.
 */
export async function POST(request: Request, ctx: Ctx) {
  const access = await dmAccess(request, ctx, { admin: true });
  if (access instanceof NextResponse) return access;
  if (!access.isAgencyOwner) {
    return NextResponse.json({ error: "Agency owner only." }, { status: 403 });
  }
  const { campaignId, contactId } = await ctx.params;
  const campaign = await loadCampaign(access.subAccountId, campaignId);
  if (campaign instanceof NextResponse) return campaign;
  if (campaign.environment !== "test") {
    return NextResponse.json({ error: "Mock events are only allowed on Test-environment pieces." }, { status: 403 });
  }
  const piece = (await campaignsCol().doc(campaignId).collection("pieces").doc(contactId).get()).data() as
    | MailPieceDoc
    | undefined;
  if (!piece?.lobId) return NextResponse.json({ error: "That piece hasn't been created at Lob yet." }, { status: 409 });

  const body = (await request.json().catch(() => ({}))) as { event?: string };
  if (!body.event || !ALLOWED.has(body.event)) {
    return NextResponse.json({ error: "Unknown mock event." }, { status: 400 });
  }
  const kind = campaign.format === "postcard_4x6" ? "postcard" : "letter";
  const result = await applyLobEvent({
    subAccountId: access.subAccountId,
    mock: true,
    event: {
      id: `evt_mock_${randomUUID()}`,
      event_type: { id: `${kind}.${body.event}` },
      date_created: new Date().toISOString(),
      body: {
        id: piece.lobId,
        metadata: { agentstack_campaign: campaignId, agentstack_contact: contactId },
        tracking_events: [{ name: `MOCK ${body.event}`, location: "MOCK" }],
      },
    },
  });
  return NextResponse.json({ ok: true, ...result });
}
