import "server-only";

import { NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase/admin";
import { requireSubAccountAdmin, requireSubAccountMember } from "@/lib/auth/require-tenancy";
import { loadWorkspaceMeter } from "@/lib/market-meter/store";
import { areaLabel, parseArea, type AreaLevel } from "@/lib/market-meter/area";
import { loadArea, loadFeed, refreshWorkspaceFeed } from "@/lib/market-meter/feed-store";

async function payload(subAccountId: string, canEdit: boolean, refreshError: string | null = null) {
  const [meter, feed, area] = await Promise.all([
    loadWorkspaceMeter(subAccountId),
    loadFeed(subAccountId),
    loadArea(subAccountId),
  ]);
  return { meter, feed, area, areaLabel: area ? areaLabel(area) : null, canEdit, refreshError };
}

/** The workspace's Market Meter: manual reading (if any), feed reading, chosen area. */
export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id: subAccountId } = await ctx.params;
  const access = await requireSubAccountMember(request, subAccountId);
  if (access instanceof NextResponse) return access;
  const canEdit = access.subAccountRole === "admin" || access.subAccountRole === "agencyOwner";
  return NextResponse.json(await payload(subAccountId, canEdit));
}

/** Owner/admin sets the geography; the reading recomputes immediately. */
export async function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id: subAccountId } = await ctx.params;
  const access = await requireSubAccountAdmin(request, subAccountId);
  if (access instanceof NextResponse) return access;
  const body = (await request.json().catch(() => null)) as { level?: string; value?: string } | null;
  const level = body?.level as AreaLevel | undefined;
  if (!level || !["zip", "county", "state", "national"].includes(level)) {
    return NextResponse.json({ error: "Choose ZIP code, county, state or national." }, { status: 400 });
  }
  const area = parseArea(level, String(body?.value ?? ""));
  if (!area) {
    const hint = level === "zip" ? "a 5-digit US ZIP code" : level === "county" ? "a county and state, like \"Fairfield County, CT\"" : "a US state, like \"CT\" or \"Connecticut\"";
    return NextResponse.json({ error: `That isn't a place we recognise. Enter ${hint}.` }, { status: 400 });
  }
  await getAdminDb().doc(`subAccounts/${subAccountId}`).set({ marketMeterArea: area }, { merge: true });
  const result = await refreshWorkspaceFeed(subAccountId);
  return NextResponse.json(await payload(subAccountId, true, result.ok ? null : result.reason));
}
