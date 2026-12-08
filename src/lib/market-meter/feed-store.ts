import "server-only";

import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebase/admin";
import type { BusinessProfileContent } from "@/types/business-profile";
import { defaultArea, isKnownArea, parentArea, zipsFor, type MarketArea } from "./area";
import { buildFeedReading, type FeedReading } from "./feed";
import { countyFor, primaryTownFromServiceArea } from "./geography";
import { fetchRentcastZip, rentcastConfigured, type RentcastZipStats } from "./rentcast";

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

export async function loadArea(subAccountId: string): Promise<MarketArea | null> {
  const db = getAdminDb();
  const [sub, profile] = await Promise.all([
    db.doc(`subAccounts/${subAccountId}`).get(),
    db.doc(`subAccounts/${subAccountId}/businessProfile/main`).get(),
  ]);
  const chosen = sub.data()?.marketMeterArea as MarketArea | undefined;
  if (chosen && isKnownArea(chosen)) return chosen;
  const town = primaryTownFromServiceArea(((profile.data() as Partial<BusinessProfileContent> | undefined)?.serviceAreas ?? "") as string);
  return defaultArea(town, town?.level === "town" ? countyFor(town.name, town.state) : null);
}

export async function loadFeed(subAccountId: string): Promise<FeedReading | null> {
  const snap = await getAdminDb().doc(`subAccounts/${subAccountId}/marketMeter/feed`).get();
  return snap.exists ? (snap.data() as FeedReading) : null;
}

export type RefreshResult =
  | { ok: true; reading: FeedReading }
  | { ok: false; reason: string };

type CachedZip = { stats: RentcastZipStats | null };

/** Recompute one workspace's reading for its chosen geography. */
export async function refreshWorkspaceFeed(subAccountId: string, now = new Date()): Promise<RefreshResult> {
  if (!rentcastConfigured()) return { ok: false, reason: "The market data feed isn't configured on this deployment yet." };
  const area = await loadArea(subAccountId);
  if (!area) return { ok: false, reason: "Choose a market (ZIP, county, state or national) for the Market Meter." };
  const db = getAdminDb();
  const month = monthKey(now);
  const zipsCol = db.collection("marketData/rentcast/zips");

  // The chosen area plus its roll-up parents, so the thin-data fallback has data.
  const needed = new Set<string>();
  zipsFor(area).forEach((z) => needed.add(z));
  for (let p = parentArea(area); p; p = parentArea(p)) zipsFor(p).forEach((z) => needed.add(z));

  const cache = new Map<string, RentcastZipStats | null>();
  const ids = [...needed];
  for (let i = 0; i < ids.length; i += 300) {
    const refs = ids.slice(i, i + 300).map((z) => zipsCol.doc(`${z}__${month}`));
    const snaps = await db.getAll(...refs);
    snaps.forEach((s, j) => s.exists && cache.set(ids[i + j], (s.data() as CachedZip).stats));
  }
  const missing = ids.filter((z) => !cache.has(z));

  if (missing.length) {
    const usageRef = db.doc("system/rentcastUsage");
    const usage = (await usageRef.get()).data() as { month?: string; calls?: number } | undefined;
    const used = usage?.month === month ? usage.calls ?? 0 : 0;
    // Fetch the chosen area first; roll-up parents only as budget allows.
    const own = new Set(zipsFor(area));
    const ordered = [...missing.filter((z) => own.has(z)), ...missing.filter((z) => !own.has(z))];
    const room = budget() - used;
    const ownMissing = missing.filter((z) => own.has(z)).length;
    if (ownMissing > room) {
      return {
        ok: false,
        reason: `This market covers ${own.size.toLocaleString("en-US")} ZIP codes. Refreshing it needs ${ownMissing.toLocaleString("en-US")} more lookups this month, but the market-data plan has ${Math.max(room, 0).toLocaleString("en-US")} left. Choose a smaller area, or the plan needs to be upgraded.`,
      };
    }
    const toFetch = ordered.slice(0, room);
    let calls = 0;
    for (let i = 0; i < toFetch.length; i += 8) {
      const batch = toFetch.slice(i, i + 8);
      const results = await Promise.all(
        batch.map(async (z) => {
          try {
            return { z, stats: await fetchRentcastZip(z), ok: true };
          } catch (err) {
            console.warn("[market-meter] rentcast lookup failed", z, err);
            return { z, stats: null, ok: false };
          }
        }),
      );
      calls += results.length;
      const w = db.batch();
      for (const r of results) {
        if (!r.ok) continue;
        cache.set(r.z, r.stats);
        w.set(zipsCol.doc(`${r.z}__${month}`), { zip: r.z, month, stats: r.stats, fetchedAt: now.toISOString() });
      }
      await w.commit();
    }
    await usageRef.set(usage?.month === month ? { month, calls: FieldValue.increment(calls) } : { month, calls }, { merge: true });
  }

  const reading = buildFeedReading(area, (z) => cache.get(z), month, now);
  if (!reading) return { ok: false, reason: "There aren't enough active listings in this market, its county or its state to describe it." };
  await db.doc(`subAccounts/${subAccountId}/marketMeter/feed`).set(reading);
  return { ok: true, reading };
}
