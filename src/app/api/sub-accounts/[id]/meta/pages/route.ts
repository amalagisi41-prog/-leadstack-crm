import "server-only";

import { NextResponse } from "next/server";
import { requireSubAccountAdmin } from "@/lib/auth/require-tenancy";
import { finalizeMetaConnection } from "@/lib/comms/meta-connect";
import { loadMetaPending } from "@/lib/comms/sub-account-secrets";

/**
 * When Facebook returned more than one Page, the admin chooses one here.
 *
 *   GET  /api/sub-accounts/[id]/meta/pages  → the Pages to choose from (names only)
 *   POST /api/sub-accounts/[id]/meta/pages  { pageId } → connect that Page
 *
 * Only the admin who signed in on Facebook can choose, within 15 minutes.
 * Tokens never leave the server.
 */
export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const access = await requireSubAccountAdmin(request, id);
  if (access instanceof NextResponse) return access;
  const pending = await loadMetaPending(id);
  if (!pending || pending.uid !== access.uid) {
    return NextResponse.json({ pages: [], expired: true });
  }
  return NextResponse.json({
    pages: pending.pages.map((p) => ({ id: p.id, name: p.name, instagramUsername: p.instagramUsername })),
    expired: false,
  });
}

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const access = await requireSubAccountAdmin(request, id);
  if (access instanceof NextResponse) return access;
  const body = (await request.json().catch(() => ({}))) as { pageId?: unknown };
  const pending = await loadMetaPending(id);
  if (!pending || pending.uid !== access.uid) {
    return NextResponse.json(
      { error: "That Facebook sign-in has expired. Click Connect Facebook & Instagram again." },
      { status: 409 },
    );
  }
  const page = pending.pages.find((p) => p.id === body.pageId);
  if (!page) return NextResponse.json({ error: "Choose one of the listed Pages." }, { status: 400 });
  try {
    const { subscribed } = await finalizeMetaConnection({
      subAccountId: id,
      uid: access.uid,
      page,
      userAccessToken: pending.userAccessToken,
      capabilities: pending.capabilities,
      grantedScopes: pending.grantedScopes,
      declinedScopes: pending.declinedScopes,
    });
    return NextResponse.json({ ok: true, subscribed });
  } catch (err) {
    console.error(`[meta/pages] connect failed sa=${id}`, err instanceof Error ? err.message : "error");
    return NextResponse.json({ error: "Couldn't finish connecting that Page. Try Connect again." }, { status: 502 });
  }
}
