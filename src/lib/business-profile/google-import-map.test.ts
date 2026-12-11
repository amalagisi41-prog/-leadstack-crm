import { afterEach, describe, expect, it, vi } from "vitest";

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

const originalFetch = global.fetch;
afterEach(() => { global.fetch = originalFetch; });

describe("listGoogleLocations failures", () => {
  it("reports an account with no Business Profile as NO_ACCOUNT", async () => {
    global.fetch = vi.fn(async () => new Response(JSON.stringify({ accounts: [] }), { status: 200 })) as never;
    await expect(listGoogleLocations("t")).rejects.toMatchObject({ code: "NO_ACCOUNT" });
  });

  it("reports an account with zero locations as NO_LOCATIONS", async () => {
    global.fetch = vi.fn(async (url: string) =>
      new URL(url).hostname === "mybusinessaccountmanagement.googleapis.com"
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


describe("Google discovery pagination", () => {
  const loc = (name: string, title = "Office") => ({ name, title });
  function mockPages(pages: Array<{ body: unknown; status?: number }>) {
    const queue = [...pages];
    const mock = vi.fn(async (url: string) => {
      const page = queue.shift();
      if (!page) throw new Error("Unexpected fetch: " + url);
      return new Response(JSON.stringify(page.body), { status: page.status ?? 200 });
    });
    global.fetch = mock as never;
    return mock;
  }

  it("follows both token chains, including empty pages, and deduplicates canonical locations", async () => {
    const fetchMock = mockPages([
      { body: { accounts: [{ name: "accounts/1" }], nextPageToken: "a+ /?" } },
      { body: { accounts: [{ name: "accounts/1" }, { name: "accounts/2" }] } },
      { body: { locations: [loc("locations/10")], nextPageToken: "l+ /?" } },
      { body: { locations: [], nextPageToken: "next" } },
      { body: { locations: [loc("accounts/1/locations/10"), loc("locations/11")] } },
      { body: { locations: [loc("locations/11"), loc("locations/12")] } },
    ]);
    const result = await listGoogleLocations("t");
    expect(result.locations.map(l => l.name)).toEqual(["locations/10", "locations/11", "locations/12"]);
    expect(chooseLocationMode(result.locations).mode).toBe("pick");
    expect(fetchMock).toHaveBeenCalledTimes(6);
    const urls = fetchMock.mock.calls.map(([url]) => new URL(url));
    expect(urls[1].searchParams.get("pageToken")).toBe("a+ /?");
    expect(urls[3].searchParams.get("pageToken")).toBe("l+ /?");
    expect(urls[4].searchParams.get("pageToken")).toBe("next");
    expect(urls[5].pathname).toBe("/v1/accounts/2/locations");
    expect(urls[5].searchParams.has("pageToken")).toBe(false);
    for (const url of urls.slice(2)) {
      expect(url.searchParams.get("readMask")).toBe("name,title,storefrontAddress");
      expect(url.searchParams.get("pageSize")).toBe("100");
    }
  });

  it("follows an empty initial account page", async () => {
    mockPages([
      { body: { accounts: [], nextPageToken: "a" } },
      { body: { accounts: [{ name: "accounts/1" }] } },
      { body: { locations: [loc("locations/1")] } },
    ]);
    expect(chooseLocationMode((await listGoogleLocations("t")).locations).mode).toBe("single");
  });

  it("does not turn duplicate locations into picker mode", async () => {
    mockPages([
      { body: { accounts: [{ name: "accounts/1" }] } },
      { body: { locations: [loc("locations/1")], nextPageToken: "l" } },
      { body: { locations: [loc("accounts/1/locations/1")] } },
    ]);
    expect(chooseLocationMode((await listGoogleLocations("t")).locations).mode).toBe("single");
  });

  it.each([403, 404, 429, 500])("rejects partial location discovery after HTTP %i", async (status) => {
    mockPages([
      { body: { accounts: [{ name: "accounts/1" }] } },
      { body: { locations: [loc("locations/1")], nextPageToken: "l" } },
      { body: {}, status },
    ]);
    await expect(listGoogleLocations("t")).rejects.toMatchObject({ code: "API_ERROR", status });
  });

  it("rejects a failed subsequent account page", async () => {
    const mock = mockPages([
      { body: { accounts: [{ name: "accounts/1" }], nextPageToken: "a" } },
      { body: {}, status: 429 },
    ]);
    await expect(listGoogleLocations("t")).rejects.toMatchObject({ code: "API_ERROR", status: 429 });
    expect(mock).toHaveBeenCalledTimes(2);
  });

  it("rejects repeated account tokens", async () => {
    mockPages([
      { body: { nextPageToken: "a" } },
      { body: { nextPageToken: "a" } },
    ]);
    await expect(listGoogleLocations("t")).rejects.toMatchObject({ code: "API_ERROR" });
  });

  it("rejects repeated location tokens", async () => {
    mockPages([
      { body: { accounts: [{ name: "accounts/1" }] } },
      { body: { nextPageToken: "l" } },
      { body: { nextPageToken: "l" } },
    ]);
    await expect(listGoogleLocations("t")).rejects.toMatchObject({ code: "API_ERROR" });
  });

  it("continues past an initial account-specific 404", async () => {
    mockPages([
      { body: { accounts: [{ name: "accounts/1" }, { name: "accounts/2" }] } },
      { body: {}, status: 404 },
      { body: { locations: [loc("locations/2")] } },
    ]);
    expect((await listGoogleLocations("t")).locations[0].name).toBe("locations/2");
  });
});
