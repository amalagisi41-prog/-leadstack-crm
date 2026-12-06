/**
 * Market Meter — one 0–100 score for a market's conditions.
 *   0 = strongest buyer's market, 50 = balanced, 100 = strongest seller's.
 *
 * Inputs are aggregate closed-MLS statistics only (SmartMLS / the MLS feed).
 * No demographic input of any kind; portal estimates never feed the score.
 *
 * WEIGHTING (documented; months of inventory carries the most weight):
 *   score = 0.50 × MOI sub-score + 0.30 × sale-to-list sub-score + 0.20 × DOM sub-score
 * Each sub-score is a piecewise-linear map of the raw input onto 0–100,
 * anchored so the market's conventional "balanced" reading lands on 50:
 *   MOI (months):   ≤2→90 · 4→60 · 5→50 · 6→40 · 9→15 · ≥12→0   (4–6 months = balanced)
 *   Sale-to-list:  ≤95%→0 · 97%→30 · 98.5%→50 · 100%→70 · ≥103%→100
 *   Median DOM:    ≤10→100 · 20→80 · 35→60 · 45→50 · 75→25 · ≥120→0
 * The rounded weighted sum is the score. Same inputs → same score.
 */

export type MeterZone =
  | "Strong Buyer's Market"
  | "Buyer's Market"
  | "Balanced Market"
  | "Seller's Market"
  | "Strong Seller's Market";

export interface MeterInputs {
  /** Active listings at the end of the month. */
  activeListings: number;
  /** Closed sales in the trailing 90 days (3 months). */
  closedSales90d: number;
  /** Sale-to-list price ratio of those closings, as a fraction (0.985 = 98.5%). */
  saleToListRatio: number;
  /** Median days on market of those closings. */
  medianDaysOnMarket: number;
}

/** Minimum closed sales in the trailing 90 days for a reading to be shown. */
export const SAMPLE_FLOOR = 15;

export const WEIGHTS = { moi: 0.5, saleToList: 0.3, dom: 0.2 } as const;

type Curve = Array<[number, number]>;
const MOI_CURVE: Curve = [[2, 90], [4, 60], [5, 50], [6, 40], [9, 15], [12, 0]];
const RATIO_CURVE: Curve = [[0.95, 0], [0.97, 30], [0.985, 50], [1.0, 70], [1.03, 100]];
const DOM_CURVE: Curve = [[10, 100], [20, 80], [35, 60], [45, 50], [75, 25], [120, 0]];

function interpolate(curve: Curve, x: number): number {
  if (x <= curve[0][0]) return curve[0][1];
  const last = curve[curve.length - 1];
  if (x >= last[0]) return last[1];
  for (let i = 1; i < curve.length; i++) {
    const [x1, y1] = curve[i];
    if (x <= x1) {
      const [x0, y0] = curve[i - 1];
      return y0 + ((x - x0) / (x1 - x0)) * (y1 - y0);
    }
  }
  return last[1];
}

export function monthsOfInventory(i: MeterInputs): number {
  const monthly = i.closedSales90d / 3;
  return monthly > 0 ? i.activeListings / monthly : Infinity;
}

export function validateInputs(i: Partial<MeterInputs>): string | null {
  const nonNeg = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v >= 0;
  if (!nonNeg(i.activeListings) || !Number.isInteger(i.activeListings)) return "Active listings must be a whole number.";
  if (!nonNeg(i.closedSales90d) || !Number.isInteger(i.closedSales90d)) return "Closed sales (90 days) must be a whole number.";
  if (!nonNeg(i.saleToListRatio) || i.saleToListRatio! < 0.5 || i.saleToListRatio! > 1.5)
    return "Sale-to-list ratio must be a fraction between 0.5 and 1.5 (e.g. 0.985).";
  if (!nonNeg(i.medianDaysOnMarket)) return "Median days on market must be zero or more.";
  return null;
}

export interface MeterScore {
  score: number;
  zone: MeterZone;
  monthsOfInventory: number;
  subScores: { moi: number; saleToList: number; dom: number };
}

export function zoneFor(score: number): MeterZone {
  if (score < 20) return "Strong Buyer's Market";
  if (score < 40) return "Buyer's Market";
  if (score <= 60) return "Balanced Market";
  if (score <= 80) return "Seller's Market";
  return "Strong Seller's Market";
}

/** Returns null when the sample is below the floor — never a guessed score. */
export function computeMeter(i: MeterInputs): MeterScore | null {
  if (validateInputs(i) || i.closedSales90d < SAMPLE_FLOOR) return null;
  const moiValue = monthsOfInventory(i);
  const subScores = {
    moi: interpolate(MOI_CURVE, moiValue),
    saleToList: interpolate(RATIO_CURVE, i.saleToListRatio),
    dom: interpolate(DOM_CURVE, i.medianDaysOnMarket),
  };
  const score = Math.round(
    WEIGHTS.moi * subScores.moi + WEIGHTS.saleToList * subScores.saleToList + WEIGHTS.dom * subScores.dom,
  );
  return { score, zone: zoneFor(score), monthsOfInventory: moiValue, subScores };
}

export type Trend = { direction: "up" | "down" | "flat"; change: number } | null;

export function trendVs(current: number, prior: number | null | undefined): Trend {
  if (prior === null || prior === undefined) return null;
  const change = current - prior;
  return { direction: change > 0 ? "up" : change < 0 ? "down" : "flat", change };
}
