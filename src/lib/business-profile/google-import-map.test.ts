import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  chooseLocationMode,
  divergentFields,
  mapGoogleProfileToBlueprint,
} from "./google-import-map";
import { GoogleBusinessError, listGoogleLocations } from "./google-business";

const profile = {
  agentName: "",
  phone: "555-0100",
  email: "",
  website: "https://example.test",
  brokerage: "",
  serviceAreas: "Downtown, Uptown",
  businessHours: "Mon–Fri 9am–5pm",
  bio: "Local agency.",
  businessName: "Example Realty",
  officeStreet: "1 Main St",
  officeCity: "Springfield",
  officeState: "IL",
  officeZip: "62701",
  specialties: "Real estate agency",
  googleBusinessProfileUrl: "https://maps.example.test/x",
};

describe("Google → Blueprint mapping", () => {
  it("maps business name to brokerage and the account holder to representativeName, never agentName", () => {
    const out = mapGoogleProfileToBlueprint(profile, { name: "Pat Owner", picture: "" });
    expect(out.brokerage).toBe("Example Realty");
    expect(out.representativeName).toBe("Pat Owner");
    expect(out).not.toHaveProperty("agentName");
    expect(out).not.toHaveProperty("email");
  });

  it("drops blank values so nothing empty overwrites a saved field", () => {
    const out = mapGoogleProfileToBlueprint({ ...profile, website: "" }, { name: "", picture: "" });
    expect(out).not.toHaveProperty("website");
    expect(out).not.toHaveProperty("representativeName");
  });
});

describe("location choice", () => {
  const a = { name: "accounts/1/locations/2", title: "A", address: "" };
  const b = { name: "accounts/1/locations/3", title: "B", address: "" };
  it("uses a single location directly", () => {
    expect(chooseLocationMode([a])).toEqual({ mode: "single", location: a });
  });
  it("asks for a pick when there are several", () => {
    expect(chooseLocationMode([a, b])).toEqual({ mode: "pick", locations: [a, b] });
  });
});

describe("divergence", () => {
  it("flags only fields where both sides have different non-blank values", () => {
    expect(
      divergentFields({ phone: "555-9999", website: "" }, { phone: "555-0100", website: "https://x.test" })
    ).toEqual(["phone"]);
  });
});

describe("listGoogleLocations failures", () => {
  it("reports an account with no Business Profile as NO_ACCOUNT", async () => {
    global.fetch = vi.fn(async () => new Response(JSON.stringify({ accounts: [] }), { status: 200 })) as never;
    await expect(listGoogleLocations("t")).rejects.toMatchObject({ code: "NO_ACCOUNT" });
  });

  it("reports an account with zero locations as NO_LOCATIONS", async () => {
    global.fetch = vi.fn(async (url: string) =>
      url.includes("/accounts")
        ? new Response(JSON.stringify({ accounts: [{ name: "accounts/1" }] }), { status: 200 })
        : new Response(JSON.stringify({ locations: [] }), { status: 200 })
    ) as never;
    await expect(listGoogleLocations("t")).rejects.toMatchObject({ code: "NO_LOCATIONS" });
  });

  it("explains an unapproved project (403) as API_ERROR with the approval hint", async () => {
    global.fetch = vi.fn(async () =>
      new Response(JSON.stringify({ error: { message: "Forbidden", status: "PERMISSION_DENIED" } }), { status: 403 })
    ) as never;
    const error = await listGoogleLocations("t").catch((e) => e);
    expect(error).toBeInstanceOf(GoogleBusinessError);
    expect(error.code).toBe("API_ERROR");
    expect(error.message).toContain("approved for the Business Profile APIs");
  });

  it("explains quota (429) as API_ERROR with a retry hint", async () => {
    global.fetch = vi.fn(async () => new Response("{}", { status: 429 })) as never;
    const error = await listGoogleLocations("t").catch((e) => e);
    expect(error.code).toBe("API_ERROR");
    expect(error.message).toContain("rate-limited");
  });
});
