import "server-only";

import { NextResponse } from "next/server";
import { requireSubAccountMember } from "@/lib/auth/require-tenancy";
import { loadWorkspaceMeter } from "@/lib/market-meter/store";

/** The workspace's Market Meter reading (or the not-enough-data state). */
export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id: subAccountId } = await ctx.params;
  const access = await requireSubAccountMember(request, subAccountId);
  if (access instanceof NextResponse) return access;
  return NextResponse.json({ meter: await loadWorkspaceMeter(subAccountId) });
}
