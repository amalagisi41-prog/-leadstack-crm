import "server-only";

export const maxDuration = 300;

import { NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase/admin";
import { requireSubAccountAdmin, requireSubAccountMember } from "@/lib/auth/require-tenancy";
import { areaLabel, parseArea, type AreaLevel, type MarketArea } from "@/lib/market-meter/area";
import { loadArea, loadFeed, loadManual, loadRefreshLog, refreshWorkspaceFeed, saveManual } from "@/lib/market-meter/feed-store";
import { resolveWorkspaceView } from "@/lib/market-meter/workspace-view";
import { validateInputs, SAMPLE_FLOOR } from "@/lib/market-meter/score";

/** The value the editor pre-fills; parseArea(level, editorValue(area)) round-trips. */
function editorValue(a: MarketArea): string {
  if (a.level === "zip" || a.level === "state") return a.code;
  if (a.level === "county") return areaLabel(a);
  return "";
}

async function payload(subAccountId: string, canEdit: boolean, refreshError: string | null = null) {
  const [feed, area, manual, lastRefresh] = await Promise.all([
    loadFeed(subAccountId),
    loadArea(subAccountId),
    loadManual(subAccountId),
    loadRefreshLog(subAccountId),
  ]);
  const label = area ? areaLabel(area) : null;
  const view = resolveWorkspaceView(label, feed, manual, lastRefresh?.ok === false && lastRefresh.areaLabel === label ? lastRefresh.reason : null);
  return {
    view,
    area: area ? { level: area.level, value: editorValue(area) } : null,
    areaLabel: label,
    manual,
    lastRefresh: canEdit ? lastRefresh : null,
    canEdit,
    refreshError,
  };
}

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id: subAccountId } = await ctx.params;
  const access = await requireSubAccountMember(request, subAccountId);
  if (access instanceof NextResponse) return access;
  const canEdit = access.subAccountRole === "admin" || access.subAccountRole === "agencyOwner";
  return NextResponse.json(await payload(subAccountId, canEdit));
}

/**
 * Admin actions:
 *   { level, value }                         set the market and refresh now
 *   { manual: { activeListings, closedSales90d, saleToListPercent, medianDaysOnMarket, month, source } }
 *   { manual: null }                         remove the manual reading
 */
export async function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id: subAccountId } = await ctx.params;
  const access = await requireSubAccountAdmin(request, subAccountId);
  if (access instanceof NextResponse) return access;
  const body = (await request.json().catch(() => null)) as
    | { level?: string; value?: string; manual?: Record<string, unknown> | null }
    | null;

  if (body && "manual" in body) {
    if (body.manual === null) {
      await saveManual(subAccountId, null);
      return NextResponse.json(await payload(subAccountId, true));
    }
    const m = body.manual ?? {};
    const num = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN);
    const inputs = {
      activeListings: num(m.activeListings),
      closedSales90d: num(m.closedSales90d),
      saleToListRatio: num(m.saleToListPercent) / 100,
      medianDaysOnMarket: num(m.medianDaysOnMarket),
    };
    const bad = validateInputs(inputs);
    if (bad) return NextResponse.json({ error: bad.replace("a fraction between 0.5 and 1.5 (e.g. 0.985)", "a percentage between 50 and 150 (e.g. 98.5)") }, { status: 400 });
    if (inputs.closedSales90d < SAMPLE_FLOOR) {
      return NextResponse.json({ error: `A manual reading needs at least ${SAMPLE_FLOOR} closed sales in the last 90 days to be reliable.` }, { status: 400 });
    }
    const month = typeof m.month === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(m.month) ? m.month : new Date().toISOString().slice(0, 7);
    const area = await loadArea(subAccountId);
    await saveManual(subAccountId, {
      areaLabel: area ? areaLabel(area) : "your market",
      month,
      inputs,
      source: typeof m.source === "string" && m.source.trim() ? m.source.trim().slice(0, 120) : "Entered by the workspace",
      enteredAt: new Date().toISOString(),
      enteredByEmail: (access as { email?: string | null }).email ?? null,
    });
    return NextResponse.json(await payload(subAccountId, true));
  }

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
