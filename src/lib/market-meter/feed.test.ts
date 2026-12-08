import { describe, expect, it } from "vitest";
import { areaLabel, parentArea, parseArea, zipsFor } from "./area";
import { buildFeedReading, feedAnswer, FEED_GAP } from "./feed";
import type { RentcastZipStats } from "./rentcast";

const stat = (zip: string, total: number, dom: number | null): RentcastZipStats => ({
  zip, totalListings: total, newListings: Math.round(total / 5), medianDaysOnMarket: dom, lastUpdated: "2026-12-01T00:00:00.000Z",
});

describe("market area picker", () => {
  it("parses and labels every level", () => {
    expect(areaLabel(parseArea("zip", "06902")!)).toBe("ZIP 06902");
    expect(areaLabel(parseArea("county", "Fairfield County, CT")!)).toBe("Fairfield County, CT");
    expect(areaLabel(parseArea("state", "Connecticut")!)).toBe("Connecticut");
    expect(areaLabel(parseArea("national", "")!)).toBe("United States");
    expect(parseArea("zip", "00000")).toBeNull();
    expect(parseArea("county", "Nowhere County, CT")).toBeNull();
  });

  it("ZIP rolls up to its county, then state", () => {
    const p = parentArea(parseArea("zip", "06902")!);
    expect(p && areaLabel(p)).toBe("Fairfield County, CT");
    expect(areaLabel(parentArea(p!)!)).toBe("Connecticut");
    expect(zipsFor(p!)).toContain("06902");
  });
});

describe("feed reading", () => {
  const county = parseArea("county", "Fairfield County, CT")!;
  const zips = zipsFor(county);

  it("reports the ZIP itself when it has enough listings", () => {
    const r = buildFeedReading(parseArea("zip", "06902")!, (z) => (z === "06902" ? stat(z, 40, 30) : null), "2026-12")!;
    expect(r.usedLabel).toBe("ZIP 06902");
    expect(r.rolledUp).toBe(false);
    expect(r.medianDaysOnMarket).toBe(30);
    expect(r.domApproximate).toBe(false);
  });

  it("rolls a thin ZIP up to the county and labels it", () => {
    const r = buildFeedReading(parseArea("zip", "06902")!, (z) => (z === "06902" ? stat(z, 3, 20) : zips.includes(z) ? stat(z, 5, 50) : null), "2026-12")!;
    expect(r.rolledUp).toBe(true);
    expect(r.usedLabel).toBe("Fairfield County, CT");
    expect(r.domApproximate).toBe(true);
  });

  it("never produces MOI or sale-to-list and Zack says so", () => {
    const r = buildFeedReading(county, (z) => stat(z, 20, 40), "2026-12")!;
    expect(r.unavailable).toEqual(["Months of inventory", "Sale-to-list ratio"]);
    const a = feedAnswer(r);
    expect(a).toMatch(/set to \*\*Fairfield County, CT\*\*/);
    expect(a).toContain(FEED_GAP);
    expect(a).not.toMatch(/bullish|bearish/i);
  });

  it("returns null rather than a guess when nothing has data", () => {
    expect(buildFeedReading(county, () => null, "2026-12")).toBeNull();
  });
});
