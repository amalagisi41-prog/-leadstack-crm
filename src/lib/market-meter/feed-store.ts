import "server-only";

import { getAdminDb } from "@/lib/firebase/admin";
import type { BusinessProfileContent } from "@/types/business-profile";
import { areaLabel, defaultArea, isKnownArea, parentArea, zipsFor, type MarketArea } from "./area";
import { aggregate, LISTING_FLOOR, readingFrom, type FeedReading } from "./feed";
import { countyFor, primaryTownFromServiceArea } from "./geography";
import { lookupRentcastZip, RentcastError, rentcastConfigured, type RentcastZipStats } from "./rentcast";

/**
 * Market Meter data economics (Prompt 69). Market data for a geography is
 * identical for every workspace in it, so it is computed once and shared:
 *
 *  - marketData/rentcast/zips/{zip}__{YYYY-MM}   per-ZIP RentCast result, shared, one lookup a ZIP a month
 *  - marketData/geoReadings/geos/{geoKey}        ONE reading per geography (zip / county / state), shared
 *  - marketData/geoRegistry/geos/{geoKey}        geographies some workspace uses (the refresh set)
 *  - system/rentcastUsage                        monthly lookup counter vs the plan
 *  - system/marketMeterPlan                      plan line for the admin log
 *
 * Paid lookups happen in exactly two places: the monthly schedule, and a
 * geography's one-time first-need compute (the first time any workspace uses
 * it — guarded by a transaction so it runs once, ever). Viewing a tab only
 * reads Firestore. National is never computed (33,791 ZIPs > every plan).
 */

export function monthKey(d = new Date()): string {
  return d.toISOString().slice(0, 7);
}

export function planSize(): number {
  const n = Number(process.env.RENTCAST_MONTHLY_CALL_BUDGET);
  return Number.isFinite(n) && n > 0 ? n : 1000;
}

export type TabLevel = "zip" | "county" | "state" | "national";
export const TAB_LEVELS: TabLevel[] = ["zip", "county", "state", "national"];

export function geoKey(a: MarketArea): string {
  return `${a.level}-${a.code}`;
}

export interface WorkspaceTabs {
  areas: Partial<Record<TabLevel, MarketArea>>;
  defaultLevel: TabLevel;
  zipSource: string | null;
  /** Workspace timezone for every date the card shows (Prompt 70 C2). */
  timezone: string;
}

/**
 * The four tabs from the workspace's own location. ZIP sources, in order:
 * the ZIP set in Workspace Settings → Market Meter, the website business
 * address, the texting-registration address, the Direct Mail return
 * address, a ZIP in the service areas.
 */
export async function loadTabs(subAccountId: string): Promise<WorkspaceTabs> {
  const db = getAdminDb();
  const [sub, profile, sites] = await Promise.all([
    db.doc(`subAccounts/${subAccountId}`).get(),
    db.doc(`subAccounts/${subAccountId}/businessProfile/main`).get(),
    db.collection(`subAccounts/${subAccountId}/website`).select("business_zip").limit(5).get(),
  ]);
  const d = (sub.data() ?? {}) as {
    timezone?: string;
    marketMeterArea?: MarketArea | null;
    marketMeterZip?: string | null;
    a2pRegistration?: { zip?: string } | null;
    directMailConfig?: { sender?: { zip?: string } | null } | null;
  };
  const serviceAreas = ((profile.data() as Partial<BusinessProfileContent> | undefined)?.serviceAreas ?? "") as string;
  const siteZip = sites.docs.map((x) => String((x.data() as { business_zip?: string }).business_zip ?? "")).find((z) => /^\d{5}/.test(z));
  const areas: Partial<Record<TabLevel, MarketArea>> = { national: { level: "national", code: "US" } };
  let zipSource: string | null = null;
  const candidates: Array<[string | null | undefined, string]> = [
    [d.marketMeterZip, "Workspace Settings → Market Meter"],
    [((profile.data() as Partial<BusinessProfileContent> | undefined)?.officeZip ?? "") as string, "Business Blueprint office address"],
    [siteZip, "website business address"],
    [d.a2pRegistration?.zip, "texting registration address"],
    [d.directMailConfig?.sender?.zip, "Direct Mail return address"],
    [/\b(\d{5})\b/.exec(serviceAreas)?.[1], "service areas"],
  ];
  for (const [z, src] of candidates) {
    const area = z ? { level: "zip" as const, code: String(z).trim().slice(0, 5) } : null;
    if (area && isKnownArea(area)) {
      areas.zip = area;
      zipSource = src;
      break;
    }
  }
  const chosen = d.marketMeterArea && isKnownArea(d.marketMeterArea) && d.marketMeterArea.level !== "national" ? d.marketMeterArea : null;
  if (chosen) areas[chosen.level] = chosen;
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
  return { areas, defaultLevel: chosen ? chosen.level : areas.county ? "county" : areas.state ? "state" : "national", zipSource, timezone: d.timezone || "America/New_York" };
}

/** The default tab's area — what Zack answers about. */
export async function loadArea(subAccountId: string): Promise<MarketArea | null> {
  const t = await loadTabs(subAccountId);
  return t.areas[t.defaultLevel] ?? null;
}

/** What one compute tried and what RentCast returned. Response data only, never the key. */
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
  trigger: "schedule" | "first-need" | "settings";
  levels: RefreshLevelLog[];
  callsThisRefresh: number;
  callsUsedThisMonth: number;
  monthlyBudget: number;
  ok: boolean;
  reason: string | null;
}

/** Shared, per-geography stored reading. `reading` is this geography's own data (no roll-up). */
export interface GeoReadingDoc {
  area: MarketArea;
  label: string;
  reading: FeedReading | null;
  log: RefreshLog;
}

export interface PlanLine {
  month: string;
  used: number;
  plan: number;
  geographiesRefreshed: number;
  projectedLookups: number;
  warn: boolean;
  computedAt: string;
}

type CachedZip = { stats: RentcastZipStats | null };

const readingsCol = () => getAdminDb().collection("marketData/geoReadings/geos");
const registryCol = () => getAdminDb().collection("marketData/geoRegistry/geos");

export async function loadGeo(area: MarketArea | null | undefined): Promise<GeoReadingDoc | null> {
  if (!area || area.level === "national") return null;
  const snap = await readingsCol().doc(geoKey(area)).get();
  return snap.exists ? (snap.data() as GeoReadingDoc) : null;
}

/**
 * Compute ONE geography from the shared per-ZIP cache, buying only the ZIPs
 * not yet looked up this month. Stores the shared reading + its log.
 */
export async function computeGeography(area: MarketArea, trigger: RefreshLog["trigger"], now = new Date()): Promise<GeoReadingDoc> {
  const db = getAdminDb();
  const month = monthKey(now);
  const label = areaLabel(area);
  const cap = planSize();
  const usageRef = db.doc("system/rentcastUsage");
  const usage = (await usageRef.get()).data() as { month?: string; calls?: number } | undefined;
  let used = usage?.month === month ? usage.calls ?? 0 : 0;
  const log: RefreshLog = { at: now.toISOString(), areaLabel: label, trigger, levels: [], callsThisRefresh: 0, callsUsedThisMonth: used, monthlyBudget: cap, ok: false, reason: null };
  const save = async (reading: FeedReading | null, reason: string | null): Promise<GeoReadingDoc> => {
    log.ok = Boolean(reading);
    log.reason = reason;
    log.callsUsedThisMonth = used;
    await usageRef.set({ month, calls: used }, { merge: true });
    const prev = await loadGeo(area);
    // Never overwrite a good reading with a failed attempt; keep the attempt in the log.
    const doc: GeoReadingDoc = { area, label, reading: reading ?? prev?.reading ?? null, log };
    await readingsCol().doc(geoKey(area)).set(doc);
    console.info("[market-meter] compute", JSON.stringify({ geo: label, trigger, calls: log.callsThisRefresh, used, cap, levels: log.levels, reason }));
    return doc;
  };

  if (area.level === "national") return save(null, "National is not computed: 33,791 ZIP lookups exceed every RentCast plan.");
  if (!rentcastConfigured()) return save(null, "The market data feed isn't configured on this deployment yet.");

  const zips = zipsFor(area);
  const zipsCol = db.collection("marketData/rentcast/zips");
  const cache = new Map<string, RentcastZipStats | null>();
  const L: RefreshLevelLog = { label, zips: zips.length, fromCache: 0, fetched: 0, withData: 0, noData: 0, unexpectedShape: 0, errors: 0, errorStatuses: {}, sampleError: null, sampleShapeKeys: null, totalListings: 0 };
  log.levels.push(L);
  for (let i = 0; i < zips.length; i += 300) {
    const ids = zips.slice(i, i + 300);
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
    return save(null, `${label} needs ${missing.length.toLocaleString("en-US")} more lookups this month, but the market-data plan has ${Math.max(cap - used, 0).toLocaleString("en-US")} left of ${cap.toLocaleString("en-US")}. It will refresh when the plan resets.`);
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
        if (x.r.kind === "data" || x.r.kind === "none") {
          const stats = x.r.kind === "data" ? x.r.stats : null;
          cache.set(x.z, stats);
          w.set(zipsCol.doc(`${x.z}__${month}`), { zip: x.z, month, stats, fetchedAt: now.toISOString() });
        } else {
          L.unexpectedShape++;
          L.sampleShapeKeys ??= x.r.keys;
        }
      } else if ("err" in x) {
        L.errors++;
        const k = String(x.status || "network");
        L.errorStatuses[k] = (L.errorStatuses[k] ?? 0) + 1;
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
  const agg = aggregate(area, (z) => cache.get(z));
  L.totalListings = agg.totalListings;
  if (agg.totalListings > 0) return save(readingFrom(area, area, agg, month, now), null);
  return save(null, `RentCast returned no listing figures for ${label}: ${L.withData} ZIPs with figures, ${L.noData} with none${L.errors ? `, ${L.errors} errors (${Object.entries(L.errorStatuses).map(([k, n]) => `HTTP ${k} ×${n}`).join(", ")})` : ""}.`);
}

/**
 * First need: the first time ANY workspace uses a geography, register it and
 * compute it once. A transaction makes this run once per geography, ever —
 * later tab views only read. Returns without buying anything otherwise.
 */
export async function registerAndFirstNeed(areas: MarketArea[], now = new Date()): Promise<void> {
  const db = getAdminDb();
  for (const area of areas) {
    if (area.level === "national") continue;
    const ref = registryCol().doc(geoKey(area));
    const isNew = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (snap.exists) {
        const last = (snap.data() as { lastUsedAt?: string }).lastUsedAt ?? "";
        if (now.getTime() - Date.parse(last || "1970-01-01") > 24 * 3600 * 1000) tx.update(ref, { lastUsedAt: now.toISOString() });
        return false;
      }
      tx.set(ref, { area, label: areaLabel(area), firstNeedAt: now.toISOString(), lastUsedAt: now.toISOString() });
      return true;
    });
    if (isNew && !(await loadGeo(area))) await computeGeography(area, "first-need", now);
  }
}

/** Distinct geographies in use across all active workspaces (never national). */
export async function geographiesInUse(): Promise<MarketArea[]> {
  const subs = await getAdminDb().collection("subAccounts").select("status").get();
  const seen = new Map<string, MarketArea>();
  for (const d of subs.docs) {
    if ((d.data() as { status?: string }).status === "archived") continue;
    const t = await loadTabs(d.id);
    for (const l of ["zip", "county", "state"] as const) {
      const a = t.areas[l];
      if (a) seen.set(geoKey(a), a);
    }
  }
  return [...seen.values()];
}

/** Projected monthly lookups = distinct ZIPs across geographies in use. */
export function projectLookups(areas: MarketArea[]): number {
  const zips = new Set<string>();
  for (const a of areas) for (const z of zipsFor(a)) zips.add(z);
  return zips.size;
}

export async function writePlanLine(areas: MarketArea[], refreshed: number, now = new Date()): Promise<PlanLine> {
  const db = getAdminDb();
  const month = monthKey(now);
  const usage = (await db.doc("system/rentcastUsage").get()).data() as { month?: string; calls?: number } | undefined;
  const plan = planSize();
  const projectedLookups = projectLookups(areas);
  const line: PlanLine = {
    month,
    used: usage?.month === month ? usage.calls ?? 0 : 0,
    plan,
    geographiesRefreshed: refreshed,
    projectedLookups,
    warn: projectedLookups > plan * 0.8,
    computedAt: now.toISOString(),
  };
  await db.doc("system/marketMeterPlan").set(line);
  return line;
}

export async function loadPlanLine(): Promise<PlanLine | null> {
  const snap = await getAdminDb().doc("system/marketMeterPlan").get();
  return snap.exists ? (snap.data() as PlanLine) : null;
}

/**
 * A tab's view, from the shared store only (zero paid calls). A ZIP or county
 * with no own reading rolls up to its county/state reading, labelled.
 */
export async function tabFeed(area: MarketArea | null | undefined): Promise<{ feed: FeedReading | null; log: RefreshLog | null }> {
  if (!area || area.level === "national") return { feed: null, log: null };
  const own = await loadGeo(area);
  if (own?.reading && own.reading.totalListings >= LISTING_FLOOR) return { feed: own.reading, log: own.log };
  for (let p = parentArea(area); p; p = parentArea(p)) {
    const up = await loadGeo(p);
    if (up?.reading && up.reading.totalListings >= LISTING_FLOOR) {
      const r = up.reading;
      return { feed: { ...r, chosen: area, chosenLabel: areaLabel(area), rolledUp: true }, log: own?.log ?? up.log };
    }
  }
  return { feed: own?.reading ?? null, log: own?.log ?? null };
}

/** Default-tab feed (Zack). */
export async function loadFeed(subAccountId: string): Promise<FeedReading | null> {
  return (await tabFeed(await loadArea(subAccountId))).feed;
}

export async function loadRefreshLog(subAccountId: string): Promise<RefreshLog | null> {
  return (await tabFeed(await loadArea(subAccountId))).log;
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
 * The plan line computed live from current counters (Prompt 70 C1), so it
 * renders in every state — including an exhausted plan before any cycle.
 * Projection = distinct ZIPs across the registered geographies in use.
 */
export async function livePlanLine(now = new Date()): Promise<PlanLine> {
  const db = getAdminDb();
  const month = monthKey(now);
  const [usage, stored, registry] = await Promise.all([
    db.doc("system/rentcastUsage").get(),
    loadPlanLine(),
    registryCol().get(),
  ]);
  const u = usage.data() as { month?: string; calls?: number } | undefined;
  const areas = registry.docs.map((d) => (d.data() as { area: MarketArea }).area).filter((a) => a && a.level !== "national");
  const plan = planSize();
  const projectedLookups = projectLookups(areas);
  return {
    month,
    used: u?.month === month ? u.calls ?? 0 : 0,
    plan,
    geographiesRefreshed: stored?.month === month ? stored.geographiesRefreshed : 0,
    projectedLookups,
    warn: projectedLookups > plan * 0.8,
    computedAt: now.toISOString(),
  };
}
