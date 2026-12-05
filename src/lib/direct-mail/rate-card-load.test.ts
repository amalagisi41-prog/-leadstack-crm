import { beforeEach, describe, expect, it, vi } from "vitest";

const docs = new Map<string, unknown>();
vi.mock("@/lib/firebase/admin", () => ({
  getAdminDb: () => ({
    doc: (path: string) => ({
      get: async () => ({ exists: docs.has(path), data: () => docs.get(path) }),
    }),
  }),
}));

import { agencyRateCardPath, loadRateCard, RATE_CARD_DOC } from "./gate";

// Synthetic fixture figures — not Lob's prices.
const card = (source: string) => ({
  source,
  effectiveDate: "2000-01-01",
  salesTaxOnPieces: false,
  tiers: {
    developer: {
      perPiece: { postcard_4x6: 1.11 },
      monthlyMailingCap: 10,
      annualMailingCap: 100,
      avIncludedPerMonth: 1,
      avOveragePerRequest: 0.1,
      monthlySubscription: 0,
    },
  },
});

describe("loadRateCard", () => {
  beforeEach(() => docs.clear());

  it("prefers the workspace's agency card", async () => {
    docs.set(agencyRateCardPath("ag1"), card("agency"));
    docs.set(RATE_CARD_DOC, card("default"));
    expect((await loadRateCard("ag1"))?.source).toBe("agency");
  });

  it("falls back to the deployment default", async () => {
    docs.set(RATE_CARD_DOC, card("default"));
    expect((await loadRateCard("ag1"))?.source).toBe("default");
  });

  it("ignores an invalid agency card instead of pricing from it", async () => {
    docs.set(agencyRateCardPath("ag1"), { source: "broken" });
    docs.set(RATE_CARD_DOC, card("default"));
    expect((await loadRateCard("ag1"))?.source).toBe("default");
  });

  it("returns null when nothing is saved, so review blocks with a reason", async () => {
    expect(await loadRateCard("ag1")).toBeNull();
    expect(await loadRateCard(null)).toBeNull();
  });
});
