import "server-only";

import { NextResponse } from "next/server";
import { verifyQStashSignature } from "@/lib/automations/qstash";
import { sendOnePiece } from "@/lib/direct-mail/campaigns-service";

/**
 * QStash callback — sends ONE Direct Mail piece to the workspace's own Lob
 * account. Signature-verified (same security model as the broadcast step).
 * Always 200 once verified: a Lob rejection is recorded on the piece, never
 * retried into a duplicate print (the create call is idempotent anyway).
 */
export async function POST(request: Request) {
  const body = await request.text();
  const signature = request.headers.get("upstash-signature") ?? "";
  if (!(await verifyQStashSignature(signature, body))) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }
  let input: { campaignId?: string; contactId?: string; subAccountId?: string };
  try {
    input = JSON.parse(body);
  } catch {
    return NextResponse.json({ ok: true, ignored: "bad body" });
  }
  if (!input.campaignId || !input.contactId || !input.subAccountId) {
    return NextResponse.json({ ok: true, ignored: "missing ids" });
  }
  const result = await sendOnePiece({
    campaignId: input.campaignId,
    contactId: input.contactId,
    subAccountId: input.subAccountId,
  });
  return NextResponse.json({ ok: true, ...result });
}
