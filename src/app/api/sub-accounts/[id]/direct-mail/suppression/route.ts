import "server-only";

import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { parseUsAddress, suppressionKey } from "@/lib/direct-mail/address";
import { suppressionCol } from "@/lib/direct-mail/campaigns-service";
import { dmAccess } from "@/lib/direct-mail/route-helpers";

type Ctx = { params: Promise<{ id: string }> };

/**
 * The workspace's do-not-mail list. Keyed by a normalized ADDRESS hash (not
 * contact id), so suppression survives list re-imports that mint new
 * contacts. Every campaign excludes these at review AND again at send time.
 */
export async function GET(request: Request, ctx: Ctx) {
  const access = await dmAccess(request, ctx);
  if (access instanceof NextResponse) return access;
  const snap = await suppressionCol(access.subAccountId).limit(5000).get();
  return NextResponse.json({
    entries: snap.docs.map((d) => ({ key: d.id, display: String(d.data().display ?? ""), reason: String(d.data().reason ?? "") })),
  });
}

/** POST { address, reason? } — add one address (free-form, US). */
export async function POST(request: Request, ctx: Ctx) {
  const access = await dmAccess(request, ctx, { admin: true });
  if (access instanceof NextResponse) return access;
  const body = (await request.json().catch(() => ({}))) as { address?: unknown; reason?: unknown };
  const parsed = parseUsAddress(typeof body.address === "string" ? body.address : "");
  if (!parsed.ok) return NextResponse.json({ error: parsed.reason }, { status: 400 });
  const a = parsed.address;
  const key = suppressionKey(a);
  await suppressionCol(access.subAccountId).doc(key).set({
    display: [a.line1, a.line2, `${a.city}, ${a.state} ${a.zip}`].filter(Boolean).join(", "),
    reason: typeof body.reason === "string" ? body.reason.trim().slice(0, 200) : "",
    createdByUid: access.uid,
    createdAt: FieldValue.serverTimestamp(),
  });
  return NextResponse.json({ ok: true, key });
}

/** DELETE ?key=… — remove one entry. */
export async function DELETE(request: Request, ctx: Ctx) {
  const access = await dmAccess(request, ctx, { admin: true });
  if (access instanceof NextResponse) return access;
  const key = new URL(request.url).searchParams.get("key") ?? "";
  if (!/^[a-f0-9]{32}$/.test(key)) return NextResponse.json({ error: "Bad key." }, { status: 400 });
  await suppressionCol(access.subAccountId).doc(key).delete();
  return NextResponse.json({ ok: true });
}
