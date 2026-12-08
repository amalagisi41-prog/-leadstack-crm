/**
 * Licensed-feed Market Meter readings (pure). Aggregates RentCast ZIP
 * statistics up to the chosen area and states plainly what the feed cannot
 * provide. Never approximates months of inventory or sale-to-list.
 */
import { areaLabel, parentArea, zipsFor, type MarketArea } from "./area";
import type { RentcastZipStats } from "./rentcast";

/** Below this many active listings an area is too thin to describe; roll up. */
export const LISTING_FLOOR = 10;

export const FEED_SOURCE = "RentCast market statistics (licensed for commercial display)";

export const FEED_GAP =
  "No score yet: our licensed data source (RentCast) publishes active-listing statistics only — no closed sales and no sold prices — so months of inventory and the sale-to-list ratio can't be calculated, and we don't estimate them.";

export interface FeedReading {
  /** The area the owner chose. */
  chosen: MarketArea;
  /** The area actually used (differs when a thin ZIP/county rolled up). */
  used: MarketArea;
  usedLabel: string;
  /** Label of the chosen area (stored so clients never load the ZIP table). */
  chosenLabel?: string;
  rolledUp: boolean;
  /** "YYYY-MM" the statistics describe. */
  month: string;
  asOf: string | null;
  zipCount: number;
  zipsWithData: number;
  totalListings: number;
  newListings: number;
  medianDaysOnMarket: number | null;
  /** True when DOM is a listing-weighted average of ZIP medians (county/state/national). */
  domApproximate: boolean;
  source: string;
  /** Inputs the feed cannot produce, by name. */
  unavailable: string[];
  refreshedAt: string;
}

export type ZipLookup = (zip: string) => RentcastZipStats | null | undefined;

export function aggregate(area: MarketArea, lookup: ZipLookup) {
  const zips = zipsFor(area);
  const rows = zips.map(lookup).filter((r): r is RentcastZipStats => Boolean(r));
  const total = rows.reduce((n, r) => n + r.totalListings, 0);
  const domRows = rows.filter((r) => r.medianDaysOnMarket !== null && r.totalListings > 0);
  const domWeight = domRows.reduce((n, r) => n + r.totalListings, 0);
  const dom = domWeight ? domRows.reduce((n, r) => n + (r.medianDaysOnMarket as number) * r.totalListings, 0) / domWeight : null;
  const asOf = rows.map((r) => r.lastUpdated).filter(Boolean).sort().pop() ?? null;
  return {
    zipCount: zips.length,
    zipsWithData: rows.length,
    totalListings: total,
    newListings: rows.reduce((n, r) => n + r.newListings, 0),
    medianDaysOnMarket: dom === null ? null : Math.round(dom),
    asOf,
  };
}

export function readingFrom(chosen: MarketArea, used: MarketArea, a: ReturnType<typeof aggregate>, month: string, now = new Date()): FeedReading {
  return {
    chosen,
    used,
    usedLabel: areaLabel(used),
    chosenLabel: areaLabel(chosen),
    rolledUp: used.level !== chosen.level || used.code !== chosen.code,
    month,
    asOf: a.asOf,
    zipCount: a.zipCount,
    zipsWithData: a.zipsWithData,
    totalListings: a.totalListings,
    newListings: a.newListings,
    medianDaysOnMarket: a.medianDaysOnMarket,
    domApproximate: used.level !== "zip",
    source: FEED_SOURCE,
    unavailable: ["Months of inventory", "Sale-to-list ratio"],
    refreshedAt: now.toISOString(),
  };
}

/**
 * Thin-data fallback: ZIP → county → state, labelled with the area used.
 * A level with some listings but fewer than the floor is kept as a fallback,
 * so partial data is shown rather than discarded.
 */
export function buildFeedReading(chosen: MarketArea, lookup: ZipLookup, month: string, now = new Date()): FeedReading | null {
  let fallback: FeedReading | null = null;
  for (let area: MarketArea | null = chosen; area; area = parentArea(area)) {
    const a = aggregate(area, lookup);
    if (a.totalListings >= LISTING_FLOOR) return readingFrom(chosen, area, a, month, now);
    if (!fallback && a.totalListings > 0) fallback = readingFrom(chosen, area, a, month, now);
  }
  return fallback;
}

/** What Zack says, from the stored reading only. */
export function feedAnswer(r: FeedReading): string {
  const where = r.rolledUp ? `${r.usedLabel} (your market, ${areaLabel(r.chosen)}, has too few listings on its own)` : r.usedLabel;
  const asOf = r.asOf ? new Date(r.asOf).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }) : r.month;
  return [
    `Your Market Meter is set to **${areaLabel(r.chosen)}**. Reading for ${where}, as of ${asOf}:`,
    "",
    `- Median days on market: ${r.medianDaysOnMarket ?? "not available"}${r.domApproximate && r.medianDaysOnMarket !== null ? " (listing-weighted across ZIP codes — approximate)" : ""}`,
    `- Active listings: ${r.totalListings.toLocaleString("en-US")} (${r.newListings.toLocaleString("en-US")} new this period)`,
    "- Months of inventory: not available",
    "- Sale-to-list ratio: not available",
    "",
    FEED_GAP + " So I can't say whether it's a buyer's or seller's market from the meter yet.",
    "",
    `Source: ${r.source}.`,
  ].join("\n");
}
