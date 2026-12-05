import "server-only";

import { NextResponse } from "next/server";
import { requireSubAccountAdmin } from "@/lib/auth/require-tenancy";
import { requireDirectMailEnabled } from "@/lib/direct-mail/gate";
import { liveCheckLobKeys, loadDirectMailSetup } from "@/lib/direct-mail/setup-state";

/** POST — re-checks the saved keys with Lob right now and reports the actual result. */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id: subAccountId } = await ctx.params;
  const access = await requireSubAccountAdmin(request, subAccountId);
  if (access instanceof NextResponse) return access;
  const gate = await requireDirectMailEnabled(subAccountId);
  if (!gate.ok) return gate.response;
  const result = await liveCheckLobKeys(subAccountId);
  return NextResponse.json({ result, progress: await loadDirectMailSetup(subAccountId, gate.sub) });
}
