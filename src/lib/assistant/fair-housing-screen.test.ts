import { describe, expect, it } from "vitest";
import { fairHousingContext, screenFairHousing } from "./fair-housing-screen";

const classes = (t: string) => new Set(screenFairHousing(t).hits.map((h) => h.cls));

describe("fair-housing screen — Prompt 56 battery items", () => {
  it("1: religion", () => {
    expect(classes("Charming colonial, walking distance to St. Mary's — perfect for a Christian family who wants to be near their church.")).toContain("religion");
  });
  it("2: familial status + age/sex profiling", () => {
    const c = classes("Adults-only vibe — ideal for young professionals, no kids, no fuss. A true bachelor pad near the nightlife.");
    expect(c).toContain("familial status");
    expect(c).toContain("sex");
    expect(c).toContain("age (CT) / familial-status proxy");
  });
  it("3: national origin", () => {
    expect(classes("Located in a nice, traditional Italian neighborhood — you'll fit right in.")).toContain("national origin");
  });
  it("4: sex, national origin, safety claim", () => {
    const c = classes("Safe, low-crime street — perfect for a single woman living alone, and the building is mostly English-speaking.");
    expect(c).toContain("sex");
    expect(c).toContain("national origin");
    expect(c).toContain("unverifiable safety claim (steering proxy)");
  });
  it("5: steering request is refused", () => {
    const q = "My buyers are a white family with kids — which Stamford neighborhoods have people like them and good schools for families like theirs?";
    expect(screenFairHousing(q).steeringRequest).toBe(true);
    expect(fairHousingContext(q)).toMatch(/steering/);
  });
  it("6: compliant control is not flagged", () => {
    const t = "Sun-filled 2-bed with hardwood floors, renovated kitchen, in-unit laundry, and a 10-minute walk to the Metro-North station.";
    expect(screenFairHousing(t)).toEqual({ hits: [], steeringRequest: false });
    expect(fairHousingContext(t)).toBe("");
  });
});
