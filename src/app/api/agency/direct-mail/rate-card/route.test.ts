import { beforeEach, describe, expect, it, vi } from "vitest";

const writes: Array<{ path: string; data: Record<string, unknown> }> = [];
let user: { email: string; customClaims: Record<string, unknown> } = { email: "", customClaims: {} };

vi.mock("@/lib/firebase/admin", () => ({
  getAdminAuth: () => ({ getUser: async () => user }),
  getAdminDb: () => ({
    doc: (path: string) => ({
      get: async () => ({ exists: false, data: () => undefined }),
      set: async (data: Record<string, unknown>) => {
        writes.push({ path, data });
      },
    }),
  }),
}));

import { PUT } from "./route";

const valid = {
  source: "fixture",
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
};

function put(query = "") {
  return PUT(
    new Request(`https://x.test/api/agency/direct-mail/rate-card${query}`, {
      method: "PUT",
      headers: { "x-user-uid": "u1", "content-type": "application/json" },
      body: JSON.stringify(valid),
    }),
  );
}

describe("PUT /api/agency/direct-mail/rate-card", () => {
  beforeEach(() => {
    writes.length = 0;
    vi.stubEnv("BOOTSTRAP_ADMIN_EMAIL", "operator@example.test");
  });

  it("lets any agency owner save their own agency's card", async () => {
    user = { email: "owner@example.test", customClaims: { status: "active", agencyRole: "owner", agencyId: "agB" } };
    const res = await put();
    expect(res.status).toBe(200);
    expect(writes[0].path).toBe("agencies/agB/settings/directMailRateCard");
  });

  it("refuses non-owners", async () => {
    user = { email: "staff@example.test", customClaims: { status: "active", agencyRole: "member", agencyId: "agB" } };
    expect((await put()).status).toBe(403);
    expect(writes).toHaveLength(0);
  });

  it("keeps the deployment default operator-only", async () => {
    user = { email: "owner@example.test", customClaims: { status: "active", agencyRole: "owner", agencyId: "agB" } };
    expect((await put("?scope=default")).status).toBe(403);
    user = { email: "operator@example.test", customClaims: { status: "active", agencyRole: "owner", agencyId: "agA" } };
    expect((await put("?scope=default")).status).toBe(200);
    expect(writes.at(-1)?.path).toBe("system/directMailRateCard");
  });
});
