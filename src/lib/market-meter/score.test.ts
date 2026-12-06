import { describe, expect, it } from "vitest";
import { computeMeter, monthsOfInventory, zoneFor } from "./score";
import { meterAnswer, resolveMeterView, type MeterReadingDoc } from "./reading";
import { geoKey, primaryTownFromServiceArea } from "./geography";

const base = { activeListings: 150, closedSales90d: 90, saleToListRatio: 0.985, medianDaysOnMarket: 45 };

describe("score", () => {
  it("is reproducible from the inputs", () => {
    const m = computeMeter(base)!;
    expect(monthsOfInventory(base)).toBe(5);
    // 0.5*50 + 0.3*50 + 0.2*50
    expect(m.score).toBe(50);
    expect(m.zone).toBe("Balanced Market");
  });
  it("seller's and buyer's extremes", () => {
    expect(computeMeter({ activeListings: 40, closedSales90d: 90, saleToListRatio: 1.03, medianDaysOnMarket: 9 })!.zone).toBe("Strong Seller's Market");
    expect(computeMeter({ activeListings: 400, closedSales90d: 60, saleToListRatio: 0.95, medianDaysOnMarket: 130 })!.zone).toBe("Strong Buyer's Market");
  });
  it("returns no score below the sample floor", () => {
    expect(computeMeter({ ...base, closedSales90d: 14 })).toBeNull();
  });
  it("zones never use stock-market words", () => {
    for (const s of [0, 25, 50, 75, 100]) expect(zoneFor(s)).not.toMatch(/bull|bear/i);
  });
});

describe("geography + resolution", () => {
  const now = new Date("2026-12-06T00:00:00Z");
  const reading = (name: string, level: "town" | "county", month: string, inputs = base): MeterReadingDoc => ({
    geoKey: geoKey({ level, name, state: "CT" }),
    geography: { level, name, state: "CT" },
    month,
    inputs,
    source: "SmartMLS monthly market statistics",
    enteredByUid: "u",
    computedAt: "x",
  });
  it("parses the service area", () => {
    expect(primaryTownFromServiceArea("Stamford, Darien, CT")).toEqual({ level: "town", name: "Stamford", state: "CT" });
  });
  it("uses the town when it clears the floor, with trend", () => {
    const rs = [reading("Stamford", "town", "2026-11"), reading("Stamford", "town", "2026-10", { ...base, activeListings: 200 })];
    const v = resolveMeterView({ level: "town", name: "Stamford", state: "CT" }, (k) => rs.filter((r) => r.geoKey === k), now);
    expect(v.state).toBe("reading");
    if (v.state === "reading") {
      expect(v.rolledUp).toBe(false);
      expect(v.trend?.direction).toBe("up");
    }
    expect(meterAnswer(v)).toBe(meterAnswer(v));
    expect(meterAnswer(v)).toMatch(/as of November 2026/);
  });
  it("rolls up to the county when the town is below the floor", () => {
    const rs = [reading("Darien", "town", "2026-11", { ...base, closedSales90d: 9 }), reading("Fairfield County", "county", "2026-11")];
    const v = resolveMeterView({ level: "town", name: "Darien", state: "CT" }, (k) => rs.filter((r) => r.geoKey === k), now);
    expect(v.state === "reading" && v.rolledUp && v.geography.name).toBe("Fairfield County");
  });
  it("shows not-enough-data instead of guessing", () => {
    const v = resolveMeterView({ level: "town", name: "Darien", state: "CT" }, () => [], now);
    expect(v.state).toBe("not-enough-data");
  });
});

import { asksAboutMarketConditions, meterCoversQuestion } from "./reading";
describe("Zack routing", () => {
  it("recognises market-condition questions", () => {
    expect(asksAboutMarketConditions("How's the market in Stamford?")).toBe(true);
    expect(asksAboutMarketConditions("Is it a buyer's market?")).toBe(true);
    expect(asksAboutMarketConditions("How do I add a contact?")).toBe(false);
  });
  it("covers the workspace's own town, even when rolled up to the county", () => {
    const v = { state: "not-enough-data", geography: { level: "county", name: "Fairfield County", state: "CT" }, reason: "" } as const;
    expect(meterCoversQuestion(v, "Darien", "Darien")).toBe(true);
    expect(meterCoversQuestion(v, null)).toBe(true);
    expect(meterCoversQuestion(v, "Hartford", "Darien")).toBe(false);
  });
});
