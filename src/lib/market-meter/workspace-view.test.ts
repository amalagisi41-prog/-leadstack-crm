import { describe, expect, it } from "vitest";
import { areaLabel, parseArea, zipsFor } from "./area";
import { buildFeedReading } from "./feed";
import { resolveWorkspaceView, workspaceMeterAnswer } from "./workspace-view";

const county = parseArea("county", "Fairfield County, CT")!;
const zip = parseArea("zip", "06902")!;
const stat = (z: string, total: number) => ({ zip: z, totalListings: total, newListings: 1, medianDaysOnMarket: 40, lastUpdated: "2026-12-01T00:00:00.000Z" });

describe("Prompt 68", () => {
  it("editor prefill round-trips for every level", () => {
    expect(parseArea("county", areaLabel(county))).toEqual(county);
    expect(parseArea("zip", "06902")).toEqual(zip);
    expect(parseArea("state", "CT")).toEqual({ level: "state", code: "CT" });
  });

  it("shows feed inputs labelled with the set geography, and rolls a thin ZIP up with a label", () => {
    const f = buildFeedReading(zip, (z) => (zipsFor(county).includes(z) ? stat(z, z === "06902" ? 2 : 5) : null), "2026-12")!;
    expect(f.usedLabel).toBe("Fairfield County, CT");
    expect(f.chosenLabel).toBe("ZIP 06902");
    const v = resolveWorkspaceView("ZIP 06902", f, null, null);
    expect(v.kind).toBe("feed");
    expect(workspaceMeterAnswer(v)).toMatch(/set to \*\*ZIP 06902\*\*/);
  });

  it("keeps a thin level's partial data rather than discarding it", () => {
    const f = buildFeedReading(county, (z) => (z === "06902" ? stat(z, 3) : null), "2026-12");
    expect(f?.totalListings).toBe(3);
  });

  it("empty state names the set geography and the real reason, never another town", () => {
    const v = resolveWorkspaceView("Fairfield County, CT", null, null, "RentCast returned no listing figures. Fairfield County, CT: checked 46 ZIP codes — 0 with figures, 0 with no figures, 46 errors (HTTP 429 ×46).");
    const a = workspaceMeterAnswer(v);
    expect(a).toMatch(/Fairfield County, CT/);
    expect(a).toMatch(/HTTP 429/);
    expect(a).not.toMatch(/Stamford|Darien/);
  });

  it("a newer manual reading scores and is labelled manual", () => {
    const f = buildFeedReading(county, (z) => stat(z, 20), "2026-12", new Date("2026-12-01"))!;
    const manual = { areaLabel: "Fairfield County, CT", month: "2026-11", source: "SmartMLS", enteredAt: "2026-12-05T00:00:00.000Z", inputs: { activeListings: 900, closedSales90d: 600, saleToListRatio: 1.01, medianDaysOnMarket: 25 } };
    const v = resolveWorkspaceView("Fairfield County, CT", f, manual, null);
    expect(v.kind).toBe("manual");
    expect(workspaceMeterAnswer(v)).toMatch(/Manual reading, entered December 5, 2026/);
  });
});
