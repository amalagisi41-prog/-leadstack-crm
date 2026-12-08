import "server-only";

import { getAdminDb } from "@/lib/firebase/admin";
import type { BusinessProfileContent } from "@/types/business-profile";
import { areaLabel, defaultArea, isKnownArea, parentArea, zipsFor, type MarketArea } from "./area";
import { aggregate, LISTING_FLOOR, readingFrom, type FeedReading } from "./feed";
import { countyFor, primaryTownFromServiceArea } from "./geography";
import { lookupRentcastZip, RentcastError, rentcastConfigured, type RentcastZipStats } from "./rentcast";

/**
 * Storage for the licensed-feed meter.
 *  - subAccounts/{id}.marketMeterArea       the owner's chosen geography
 *  - subAccounts/{id}/marketMeter/feed      the latest computed reading
 *  - marketData/rentcast/zips/{zip}__{YYYY-MM}  shared per-ZIP cache: each ZIP
 *    is fetched at most once a month for the whole deployment
 *  - system/rentcastUsage                   monthly call counter vs budget
 */

export function monthKey(d = new Date()): string {
  return d.toISOString().slice(0, 7);
}

function budget(): number {
  const n = Number(process.env.RENTCAST_MONTHLY_CALL_BUDGET);
  return Number.isFinite(n) && n > 0 ? n : 1000;
}

export type TabLevel = "zip" | "county" | "state" | "national";
export const TAB_LEVELS: TabLevel[] = ["zip", "county", "state", "national"];

export interface WorkspaceTabs {
  areas: Partial<Record<TabLevel, MarketArea>>;
  defaultLevel: TabLevel;
  /** Where the ZIP came from, for honest empty states. */
  zipSource: string | null;
}

/**
 * The four Market Meter tabs, worked out from the workspace's own location
 * (Prompt 68 addendum) — the user never types a place. ZIP comes from the
 * business address on file (texting registration, then Direct Mail return
 * address, then a ZIP in the service areas); county from that ZIP or the
 * service-area town; state from the county. An admin-set market in
 * Workspace Settings overrides its own level and becomes the default tab.
 */
export async function loadTabs(subAccountId: string): Promise<WorkspaceTabs> {
  const db = getAdminDb();
  const [sub, profile] = await Promise.all([
    db.doc(`subAccounts/${subAccountId}`).get(),
    db.doc(`subAccounts/${subAccountId}/businessProfile/main`).get(),
  ]);
  const d = (sub.data() ?? {}) as {
    marketMeterArea?: MarketArea | null;
    a2pRegistration?: { zip?: string } | null;
    directMailConfig?: { sender?: { zip?: string } | null } | null;
  };
  const serviceAreas = ((profile.data() as Partial<BusinessProfileContent> | undefined)?.serviceAreas ?? "") as string;
  const areas: Partial<Record<TabLevel, MarketArea>> = { national: { level: "national", code: "US" } };
  let zipSource: string | null = null;
  const candidates: Array<[string | undefined, string]> = [
    [d.a2pRegistration?.zip, "business address (texting registration)"],
    [d.directMailConfig?.sender?.zip, "Direct Mail return address"],
    [/\b(\d{5})\b/.exec(serviceAreas)?.[1], "service areas"],
  ];
  for (const [z, src] of candidates) {
    const area = z ? { level: "zip" as const, code: z.trim().slice(0, 5) } : null;
    if (area && isKnownArea(area)) {
      areas.zip = area;
      zipSource = src;
      break;
    }
  }
  const chosen = d.marketMeterArea && isKnownArea(d.marketMeterArea) ? d.marketMeterArea : null;
  if (chosen) {
    areas[chosen.level] = chosen;
    if (chosen.level === "zip") zipSource = "set in Workspace Settings";
  }
  if (!areas.county) {
    const fromZip = areas.zip ? parentArea(areas.zip) : null;
    if (fromZip) areas.county = fromZip;
    else {
      const town = primaryTownFromServiceArea(serviceAreas);
      const def = defaultArea(town, town?.level === "town" ? countyFor(town.name, town.state) : null);
      if (def?.level === "county") areas.county = def;
      else if (def?.level === "state" && !areas.state) areas.state = def;
    }
  }
  if (!areas.state && areas.county) areas.state = parentArea(areas.county) ?? undefined;
  return { areas, defaultLevel: chosen ? chosen.level : areas.county ? "county" : areas.state ? "state" : "national", zipSource };
}

/** The default tab's area — what Zack answers about. */
export async function loadArea(subAccountId: string): Promise<MarketArea | null> {
  const t = await loadTabs(subAccountId);
  return t.areas[t.defaultLevel] ?? null;
}

export async function loadFeed(subAccountId: string, level?: TabLevel): Promise<FeedReading | null> {
  const lv = level ?? (await loadTabs(subAccountId)).defaultLevel;
  const snap = await getAdminDb().doc(`subAccounts/${subAccountId}/marketMeter/feed_${lv}`).get();
  return snap.exists ? (snap.data() as FeedReading) : null;
}

/** What one refresh tried and what RentCast returned, per geography level. Stored as evidence. */
export interface RefreshLevelLog {
  label: string;
  zips: number;
  fromCache: number;
  fetched: number;
  withData: number;
  noData: number;
  unexpectedShape: number;
  errors: number;
  errorStatuses: Record<string, number>;
  sampleError: string | null;
  sampleShapeKeys: string[] | null;
  totalListings: number;
}

export interface RefreshLog {
  at: string;
  areaLabel: string;
  levels: RefreshLevelLog[];
  callsThisRefresh: number;
  callsUsedThisMonth: number;
  monthlyBudget: number;
  ok: boolean;
  reason: string | null;
}

export type RefreshResult =
  | { ok: true; reading: FeedReading; log: RefreshLog }
  | { ok: false; reason: string; log: RefreshLog | null };

type CachedZip = { stats: RentcastZipStats | null };

export async function loadRefreshLog(subAccountId: string, level?: TabLevel): Promise<RefreshLog | null> {
  const lv = level ?? (await loadTabs(subAccountId)).defaultLevel;
  const snap = await getAdminDb().doc(`subAccounts/${subAccountId}/marketMeter/lastRefresh_${lv}`).get();
  return snap.exists ? (snap.data() as RefreshLog) : null;
}

function describeLevel(l: RefreshLevelLog): string {
  const parts = [`${l.withData} with figures`, `${l.noData} with no figures`];
  if (l.unexpectedShape) parts.push(`${l.unexpectedShape} in an unexpected format`);
  if (l.errors) parts.push(`${l.errors} errors (${Object.entries(l.errorStatuses).map(([k, v]) => `HTTP ${k} ×${v}`).join(", ")})`);
  return `${l.label}: checked ${l.zips} ZIP codes — ${parts.join(", ")}`;
}

/**
 * Recompute one workspace's reading. Fetches the chosen area first and only
 * walks up (county, then state) when it is too thin, so a county refresh
 * costs about one lookup per ZIP in that county. Failed lookups are not
 * cached; RentCast "no figures" answers are, for the month.
 */
export async function refreshWorkspaceFeed(subAccountId: string, tab: TabLevel, area: MarketArea | null, now = new Date()): Promise<RefreshResult> {
  if (!rentcastConfigured()) return { ok: false, reason: "The market data feed isn't configured on this deployment yet.", log: null };
  if (!area) return { ok: false, reason: "No location on file for this tab yet.", log: null };
  const db = getAdminDb();
  const month = monthKey(now);
  const zipsCol = db.collection("marketData/rentcast/zips");
  const usageRef = db.doc("system/rentcastUsage");
  const usage = (await usageRef.get()).data() as { month?: string; calls?: number } | undefined;
  let used = usage?.month === month ? usage.calls ?? 0 : 0;
  const cap = budget();
  const cache = new Map<string, RentcastZipStats | null>();
  const log: RefreshLog = { at: now.toISOString(), areaLabel: areaLabel(area), levels: [], callsThisRefresh: 0, callsUsedThisMonth: used, monthlyBudget: cap, ok: false, reason: null };

  const finish = async (reading: FeedReading | null, reason: string | null): Promise<RefreshResult> => {
    log.ok = Boolean(reading);
    log.reason = reason;
    log.callsUsedThisMonth = used;
    await usageRef.set({ month, calls: used }, { merge: true });
    await db.doc(`subAccounts/${subAccountId}/marketMeter/lastRefresh_${tab}`).set(log);
    console.info("[market-meter] refresh", subAccountId, JSON.stringify({ area: log.areaLabel, levels: log.levels, calls: log.callsThisRefresh, used, cap }));
    if (reading) {
      await db.doc(`subAccounts/${subAccountId}/marketMeter/feed_${tab}`).set(reading);
      return { ok: true, reading, log };
    }
    return { ok: false, reason: reason ?? "No reading.", log };
  };

  let fallback: FeedReading | null = null;
  for (let level: MarketArea | null = area; level; level = parentArea(level)) {
    const zips = zipsFor(level);
    const L: RefreshLevelLog = { label: areaLabel(level), zips: zips.length, fromCache: 0, fetched: 0, withData: 0, noData: 0, unexpectedShape: 0, errors: 0, errorStatuses: {}, sampleError: null, sampleShapeKeys: null, totalListings: 0 };
    log.levels.push(L);

    for (let i = 0; i < zips.length; i += 300) {
      const ids = zips.slice(i, i + 300).filter((z) => !cache.has(z));
      if (!ids.length) continue;
      const snaps = await db.getAll(...ids.map((z) => zipsCol.doc(`${z}__${month}`)));
      snaps.forEach((snap, j) => {
        if (snap.exists) {
          cache.set(ids[j], (snap.data() as CachedZip).stats);
          L.fromCache++;
        }
      });
    }
    const missing = zips.filter((z) => !cache.has(z));
    if (missing.length > cap - used) {
      const reason = `${areaLabel(level)} covers ${zips.length.toLocaleString("en-US")} ZIP codes. Refreshing it needs ${missing.length.toLocaleString("en-US")} more lookups this month, but the market-data plan has ${Math.max(cap - used, 0).toLocaleString("en-US")} left of ${cap.toLocaleString("en-US")}. Choose a smaller area, or the plan needs to be upgraded.`;
      if (fallback) return finish(fallback, null);
      return finish(null, reason);
    }

    for (let i = 0; i < missing.length; i += 4) {
      const batch = missing.slice(i, i + 4);
      const results = await Promise.all(batch.map(async (z) => {
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            return { z, r: await lookupRentcastZip(z) };
          } catch (err) {
            const status = err instanceof RentcastError ? err.status : 0;
            if (status === 429 && attempt === 0) {
              await new Promise((res) => setTimeout(res, 1500));
              continue;
            }
            return { z, err: err instanceof Error ? err.message : String(err), status };
          }
        }
        return { z, err: "retry exhausted", status: 429 };
      }));
      used += results.length;
      log.callsThisRefresh += results.length;
      L.fetched += results.length;
      const w = db.batch();
      for (const x of results) {
        if ("r" in x && x.r) {
          if (x.r.kind === "data") {
            cache.set(x.z, x.r.stats);
            w.set(zipsCol.doc(`${x.z}__${month}`), { zip: x.z, month, stats: x.r.stats, fetchedAt: now.toISOString() });
          } else if (x.r.kind === "none") {
            cache.set(x.z, null);
            w.set(zipsCol.doc(`${x.z}__${month}`), { zip: x.z, month, stats: null, fetchedAt: now.toISOString() });
          } else {
            L.unexpectedShape++;
            L.sampleShapeKeys ??= x.r.keys;
          }
        } else if ("err" in x) {
          L.errors++;
          L.errorStatuses[String(x.status || "network")] = (L.errorStatuses[String(x.status || "network")] ?? 0) + 1;
          L.sampleError ??= x.err ?? null;
        }
      }
      await w.commit();
    }

    for (const z of zips) {
      if (!cache.has(z)) continue;
      if (cache.get(z)) L.withData++;
      else L.noData++;
    }
    const agg = aggregate(level, (z) => cache.get(z));
    L.totalListings = agg.totalListings;
    if (agg.totalListings >= LISTING_FLOOR) return finish(readingFrom(area, level, agg, month, now), null);
    if (!fallback && agg.totalListings > 0) fallback = readingFrom(area, level, agg, month, now);
  }
  if (fallback) return finish(fallback, null);
  return finish(null, `RentCast returned no listing figures. ${log.levels.map(describeLevel).join("; ")}.`);
}

/** Operator-entered figures for the workspace's chosen market (Prompt 68 Fix 5). */
export interface ManualReading {
  areaLabel: string;
  month: string;
  inputs: import("./score").MeterInputs;
  source: string;
  enteredAt: string;
  enteredByEmail: string | null;
}

export async function loadManual(subAccountId: string): Promise<ManualReading | null> {
  const snap = await getAdminDb().doc(`subAccounts/${subAccountId}/marketMeter/manual`).get();
  return snap.exists ? (snap.data() as ManualReading) : null;
}

export async function saveManual(subAccountId: string, m: ManualReading | null): Promise<void> {
  const ref = getAdminDb().doc(`subAccounts/${subAccountId}/marketMeter/manual`);
  if (m) await ref.set(m);
  else await ref.delete();
}

/**
 * Fetch-on-view: refresh a tab when it has no reading for this month and it
 * hasn't been attempted in the last 24 hours (so a failing source isn't
 * hammered and the lookup budget isn't burned by page views).
 */
export async function ensureTabFresh(subAccountId: string, tab: TabLevel, area: MarketArea | null, now = new Date()): Promise<void> {
  if (!area || !rentcastConfigured()) return;
  const [feed, log] = await Promise.all([loadFeed(subAccountId, tab), loadRefreshLog(subAccountId, tab)]);
  const sameArea = (f: FeedReading | null) => f && f.chosen.level === area.level && f.chosen.code === area.code;
  if (feed && sameArea(feed) && feed.month === monthKey(now)) return;
  if (log && log.areaLabel === areaLabel(area) && now.getTime() - Date.parse(log.at) < 24 * 3600 * 1000) return;
  await refreshWorkspaceFeed(subAccountId, tab, area, now);
}
