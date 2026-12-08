/**
 * A stored Market Meter reading and how a workspace's widget resolves one.
 * Pure — the Firestore layer (store.ts) loads docs and hands them here.
 */
import { computeMeter, SAMPLE_FLOOR, trendVs, type MeterInputs, type MeterZone, type Trend } from "./score";
import { countyFor, geoKey, type MeterGeography } from "./geography";

/** Stored at agencies/{agencyId}/marketMeterReadings/{geoKey}__{YYYY-MM}. */
export interface MeterReadingDoc {
  geoKey: string;
  geography: MeterGeography;
  /** Month the statistics describe, "YYYY-MM". */
  month: string;
  inputs: MeterInputs;
  /** Where the figures came from, e.g. "SmartMLS monthly market statistics". */
  source: string;
  enteredByUid: string;
  computedAt: string;
}

export type MeterView =
  | {
      state: "reading";
      geography: MeterGeography;
      /** "town" when the town cleared the floor; "county" when rolled up. */
      rolledUp: boolean;
      month: string;
      source: string;
      inputs: MeterInputs;
      monthsOfInventory: number;
      score: number;
      zone: MeterZone;
      trend: Trend;
      /** True when the newest reading is more than one month behind. */
      stale: boolean;
    }
  | { state: "not-enough-data"; geography: MeterGeography | null; reason: string };

function byMonthDesc(a: MeterReadingDoc, b: MeterReadingDoc) {
  return b.month.localeCompare(a.month);
}

export function monthsBehind(month: string, now: Date): number {
  const [y, m] = month.split("-").map(Number);
  return (now.getUTCFullYear() - y) * 12 + (now.getUTCMonth() + 1 - m);
}

function viewFrom(readings: MeterReadingDoc[], rolledUp: boolean, now: Date): MeterView | null {
  const sorted = [...readings].sort(byMonthDesc);
  const latest = sorted[0];
  if (!latest) return null;
  const meter = computeMeter(latest.inputs);
  if (!meter) return null;
  const prior = sorted[1] ? computeMeter(sorted[1].inputs) : null;
  return {
    state: "reading",
    geography: latest.geography,
    rolledUp,
    month: latest.month,
    source: latest.source,
    inputs: latest.inputs,
    monthsOfInventory: meter.monthsOfInventory,
    score: meter.score,
    zone: meter.zone,
    trend: trendVs(meter.score, prior?.score),
    stale: monthsBehind(latest.month, now) > 2,
  };
}

/**
 * Town reading when it clears the floor; otherwise the county reading;
 * otherwise "not enough data". Never estimates.
 */
export function resolveMeterView(
  town: MeterGeography | null,
  readingsFor: (key: string) => MeterReadingDoc[],
  now = new Date(),
): MeterView {
  if (!town) {
    return { state: "not-enough-data", geography: null, reason: "No service area is on file for this workspace." };
  }
  const own = viewFrom(readingsFor(geoKey(town)), false, now);
  if (own) return own;
  if (town.level === "town") {
    const county = countyFor(town.name, town.state);
    if (county) {
      const c = viewFrom(readingsFor(geoKey({ level: "county", name: county, state: town.state })), true, now);
      if (c) return c;
    }
  }
  return {
    state: "not-enough-data",
    geography: town,
    reason: `No reading yet for this market (a manual reading needs at least ${SAMPLE_FLOOR} closed sales in 90 days).`,
  };
}

export function monthLabel(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
}

export function geographyLabel(v: Extract<MeterView, { state: "reading" }>): string {
  return `${v.geography.name}, ${v.geography.state}${v.rolledUp ? " (county reading)" : ""}`;
}

/** The fixed sentence Zack uses: identical figures every time it is asked. */
export function meterAnswer(v: MeterView): string {
  if (v.state !== "reading") {
    const where = v.geography ? `${v.geography.name}, ${v.geography.state}` : "your market";
    return `The Market Meter has no reading for ${where} yet. ${v.reason}`;
  }
  const pct = (v.inputs.saleToListRatio * 100).toFixed(1);
  const trend = v.trend
    ? v.trend.direction === "flat"
      ? " Unchanged from the prior month."
      : ` ${v.trend.direction === "up" ? "Up" : "Down"} ${Math.abs(v.trend.change)} points from the prior month.`
    : "";
  return [
    `Per your Market Meter, ${geographyLabel(v)} is a **${v.zone}** — score ${v.score} of 100 (0 = strongest buyer's market, 50 = balanced, 100 = strongest seller's), as of ${monthLabel(v.month)}.${trend}`,
    "",
    `- Months of inventory: ${v.monthsOfInventory.toFixed(1)} (${v.inputs.activeListings} active listings ÷ ${(v.inputs.closedSales90d / 3).toFixed(1)} closed sales a month)`,
    `- Sale-to-list price ratio: ${pct}% (trailing 90 days, ${v.inputs.closedSales90d} closings)`,
    `- Median days on market: ${v.inputs.medianDaysOnMarket}`,
    "",
    `Source: ${v.source} (manually entered), ${monthLabel(v.month)}.${v.stale ? " This reading is more than two months old." : ""}`,
  ].join("\n");
}

/** "How's the market?", "is it a buyer's or seller's market?" and similar. */
export function asksAboutMarketConditions(q: string): boolean {
  return /\b(how('?s| is| are)\b.{0,20}\b(the )?(market|things)\b|market (conditions|meter|temperature|right now|update)|buyer'?s market|seller'?s market|balanced market|hot market|cold market)\b/i.test(q);
}

/**
 * The meter answers for its own geography only. A question naming another
 * town falls through to web research (Prompt 54).
 */
export function meterCoversQuestion(v: MeterView, namedPlace: string | null, workspaceTown?: string | null): boolean {
  if (!namedPlace) return true;
  const norm = (x: string) => x.toLowerCase().replace(/,?\s*(ct|connecticut)$/i, "").replace(/ county$/, "").trim();
  const named = norm(namedPlace);
  return [v.geography?.name, workspaceTown].some((n) => n && norm(n) === named);
}
