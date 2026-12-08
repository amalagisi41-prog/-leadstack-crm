import "server-only";

import { NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase/admin";
import { requireSubAccountAdmin, requireSubAccountMember } from "@/lib/auth/require-tenancy";
import { areaLabel, parseArea, type AreaLevel } from "@/lib/market-meter/area";
import {
  ensureTabFresh,
  loadFeed,
  loadManual,
  loadRefreshLog,
  loadTabs,
  refreshWorkspaceFeed,
  saveManual,
  TAB_LEVELS,
  type TabLevel,
} from "@/lib/market-meter/feed-store";
import { resolveWorkspaceView } from "@/lib/market-meter/workspace-view";
import { SAMPLE_FLOOR, validateInputs } from "@/lib/market-meter/score";

export const maxDuration = 300;

/**
 * GET ?tab=zip|county|state|national — one tab of the workspace's Market
 * Meter. Loads the reading automatically when this month's is missing
 * (fetch on view). Manual readings apply to the default tab only.
 */
export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id: subAccountId } = await ctx.params;
  const access = await requireSubAccountMember(request, subAccountId);
  if (access instanceof NextResponse) return access;
  const canEdit = access.subAccountRole === "admin" || access.subAccountRole === "agencyOwner";
  const tabs = await loadTabs(subAccountId);
  const asked = new URL(request.url).searchParams.get("tab") as TabLevel | null;
  const tab: TabLevel = asked && TAB_LEVELS.includes(asked) ? asked : tabs.defaultLevel;
  const area = tabs.areas[tab] ?? null;
  await ensureTabFresh(subAccountId, tab, area).catch((err) => console.error("[market-meter] fetch-on-view", err));
  const [feed, manual, log] = await Promise.all([
    loadFeed(subAccountId, tab),
    tab === tabs.defaultLevel ? loadManual(subAccountId) : Promise.resolve(null),
    loadRefreshLog(subAccountId, tab),
  ]);
  const label = area ? areaLabel(area) : null;
  const noLocation =
    tab === "zip" ? "No ZIP code on file for this workspace yet — it comes from the business address." : "No location on file for this workspace yet.";
  const view = area
    ? resolveWorkspaceView(label, feed, manual, log?.ok === false && log.areaLabel === label ? log.reason : null)
    : ({ kind: "empty", areaLabel: null, reason: noLocation } as const);
  return NextResponse.json({
    tab,
    defaultTab: tabs.defaultLevel,
    tabs: Object.fromEntries(TAB_LEVELS.map((l) => [l, tabs.areas[l] ? areaLabel(tabs.areas[l]!) : null])),
    view,
    lastRefresh: canEdit ? log : null,
    canEdit,
  });
}

/**
 * Workspace Settings → Market Meter (admin only):
 *   { market: { level, value } | null }  set or clear an override market
 *   { manual: {...} | null }             save or remove a Manual reading
 */
export async function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id: subAccountId } = await ctx.params;
  const access = await requireSubAccountAdmin(request, subAccountId);
  if (access instanceof NextResponse) return access;
  const body = (await request.json().catch(() => null)) as
    | { market?: { level?: string; value?: string } | null; manual?: Record<string, unknown> | null }
    | null;
  if (!body) return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });

  if ("market" in body) {
    if (body.market === null) {
      await getAdminDb().doc(`subAccounts/${subAccountId}`).set({ marketMeterArea: null }, { merge: true });
      return NextResponse.json({ ok: true });
    }
    const level = body.market?.level as AreaLevel | undefined;
    const area = level ? parseArea(level, String(body.market?.value ?? "")) : null;
    if (!area) return NextResponse.json({ error: "That isn't a place we recognise." }, { status: 400 });
    await getAdminDb().doc(`subAccounts/${subAccountId}`).set({ marketMeterArea: area }, { merge: true });
    const r = await refreshWorkspaceFeed(subAccountId, area.level, area);
    return NextResponse.json({ ok: true, label: areaLabel(area), refreshError: r.ok ? null : r.reason });
  }

  if ("manual" in body) {
    if (body.manual === null) {
      await saveManual(subAccountId, null);
      return NextResponse.json({ ok: true });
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
      return NextResponse.json({ error: `A manual reading needs at least ${SAMPLE_FLOOR} closed sales in the last 90 days.` }, { status: 400 });
    }
    const month = typeof m.month === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(m.month) ? m.month : new Date().toISOString().slice(0, 7);
    const tabs = await loadTabs(subAccountId);
    const area = tabs.areas[tabs.defaultLevel];
    await saveManual(subAccountId, {
      areaLabel: area ? areaLabel(area) : "your market",
      month,
      inputs,
      source: typeof m.source === "string" && m.source.trim() ? m.source.trim().slice(0, 120) : "Entered by the workspace",
      enteredAt: new Date().toISOString(),
      enteredByEmail: access.email || null,
    });
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ error: "Nothing to change." }, { status: 400 });
}
