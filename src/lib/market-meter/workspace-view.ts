/**
 * What the workspace's Market Meter shows right now — one resolver for the
 * card AND Zack, so they never disagree. Pure.
 *   manual  — operator figures, newer than the last feed refresh (scored)
 *   feed    — licensed RentCast inputs (no score)
 *   empty   — nothing on file for the chosen market, with the real reason
 */
import { computeMeter, type MeterScore } from "./score";
import { feedAnswer, type FeedReading } from "./feed";
import { monthLabel } from "./reading";

export interface ManualLike {
  areaLabel: string;
  month: string;
  inputs: { activeListings: number; closedSales90d: number; saleToListRatio: number; medianDaysOnMarket: number };
  source: string;
  enteredAt: string;
}

export type WorkspaceMeterView =
  | { kind: "manual"; areaLabel: string; manual: ManualLike; meter: MeterScore }
  | { kind: "feed"; areaLabel: string; feed: FeedReading }
  | { kind: "empty"; areaLabel: string | null; reason: string };

export function resolveWorkspaceView(
  areaLabel: string | null,
  feed: FeedReading | null,
  manual: ManualLike | null,
  lastRefreshReason: string | null,
): WorkspaceMeterView {
  const feedForArea = feed && (!areaLabel || (feed.chosenLabel ?? feed.usedLabel) === areaLabel) ? feed : null;
  if (manual && (!feedForArea || manual.enteredAt > feedForArea.refreshedAt)) {
    const meter = computeMeter(manual.inputs);
    if (meter) return { kind: "manual", areaLabel: manual.areaLabel, manual, meter };
  }
  if (feedForArea) return { kind: "feed", areaLabel: areaLabel ?? feedForArea.usedLabel, feed: feedForArea };
  return {
    kind: "empty",
    areaLabel,
    reason: lastRefreshReason ?? (areaLabel ? "The first refresh for this market hasn't run yet." : "Choose a market for the Market Meter."),
  };
}



export function enteredOn(iso: string, timeZone = "America/New_York"): string {
  return new Date(iso).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone });
}

/** Zack's answer — always the set geography first, in the meter's own terms. */
export function workspaceMeterAnswer(v: WorkspaceMeterView, timeZone?: string): string {
  if (v.kind === "feed") return feedAnswer(v.feed);
  if (v.kind === "manual") {
    const m = v.manual;
    return [
      `Your Market Meter is set to **${v.areaLabel}**. Manual reading, entered ${enteredOn(m.enteredAt, timeZone)} for ${monthLabel(m.month)}: **${v.meter.zone}** — score ${v.meter.score} of 100 (0 = strongest buyer's market, 50 = balanced, 100 = strongest seller's).`,
      "",
      `- Months of inventory: ${v.meter.monthsOfInventory.toFixed(1)} (${m.inputs.activeListings} active ÷ ${(m.inputs.closedSales90d / 3).toFixed(1)} sales a month)`,
      `- Sale-to-list: ${(m.inputs.saleToListRatio * 100).toFixed(1)}% (${m.inputs.closedSales90d} closings, 90 days)`,
      `- Median days on market: ${m.inputs.medianDaysOnMarket}`,
      "",
      `Source: ${m.source} (manually entered).`,
    ].join("\n");
  }
  return `Your Market Meter is set to **${v.areaLabel ?? "no market yet"}**, and there's no reading on file. ${v.reason}\n\nI won't substitute another town's figures for your market.`;
}
