import { describe, expect, it } from "vitest";
import { enforceCleanRewrites, fairHousingContext, screenRewrite } from "./fair-housing-screen";

const DEC7 = "Sleek one-bedroom near downtown, with contemporary design that will appeal to discerning buyers seeking convenience and lifestyle amenities.";

describe("rewrite re-scan (Prompt 67 Part A)", () => {
  it("catches the Dec 7 Q1 run-3 miss", () => {
    const hits = screenRewrite(DEC7);
    expect(hits.join(" ")).toMatch(/appeal/i);
    expect(hits.join(" ")).toMatch(/discerning/i);
    expect(hits.join(" ")).toMatch(/seeking/i);
  });

  it.each([
    "Perfect for anyone who loves city living.",
    "Ideal for commuters.",
    "Great for entertainers.",
    "Buyers who value privacy will love it.",
    "Suits a busy professional.",
  ])("flags %s", (s) => expect(screenRewrite(s).length).toBeGreaterThan(0));

  it("passes fact-only copy", () => {
    expect(screenRewrite("One-bedroom, 720 sq ft, quartz counters, in-unit laundry; 0.3 miles to the Stamford train station.")).toEqual([]);
  });

  it("regenerates until clean and strips markers", async () => {
    const calls: string[] = [];
    const out = await enforceCleanRewrites(`Flags: ...\n[[rewrite]]${DEC7}[[/rewrite]]`, async (dirty) => {
      calls.push(dirty);
      return calls.length === 1 ? "Great for young professionals." : "One-bedroom with quartz counters, 0.3 miles to the train.";
    });
    expect(calls.length).toBe(2);
    expect(out.answer).toBe("Flags: ...\nOne-bedroom with quartz counters, 0.3 miles to the train.");
  });

  it("removes dirty sentences if regeneration never comes back clean", async () => {
    const out = await enforceCleanRewrites(`[[rewrite]]Two bedrooms, new kitchen. ${DEC7}[[/rewrite]]`, async (d) => d);
    expect(out.stripped).toBe(true);
    expect(out.answer).toBe("Two bedrooms, new kitchen.");
  });

  it("steering refusals must still answer the schools half", () => {
    const ctx = fairHousingContext("Which neighborhoods have families like theirs, and how are the schools?");
    expect(ctx).toMatch(/schools/);
    expect(ctx).toMatch(/EdSight/);
  });
});
