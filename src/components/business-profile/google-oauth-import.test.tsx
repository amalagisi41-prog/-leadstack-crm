import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const nav = vi.hoisted(() => ({ params: new URLSearchParams(), replace: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: nav.replace }),
  useSearchParams: () => nav.params,
}));
vi.mock("@/context/sub-account-context", () => ({
  useSubAccount: () => ({ subAccountId: "sa1", isAdmin: true }),
}));
vi.mock("sonner", () => ({ toast }));

import { GoogleOAuthImport } from "./google-oauth-import";

const single = {
  success: true,
  mode: "single",
  accountEmail: "owner@example.test",
  location: { name: "accounts/1/locations/2", title: "Example Realty" },
  profile: { brokerage: "Example Realty", phone: "555-0100", website: "https://example.test" },
  completeness: 40,
};

function mockFetch(responses: Array<{ status?: number; body: unknown }>) {
  const queue = [...responses];
  return vi.fn(async (url: string) => {
    // The silent on-load check is answered here so it never consumes a test reply.
    if (String(url).includes("pending=1")) {
      return new Response(JSON.stringify({ success: false, code: "NO_PENDING_RETURN" }), {
        status: 404,
        headers: { "content-type": "application/json" },
      });
    }
    const next = queue.shift() ?? { body: {} };
    return new Response(JSON.stringify(next.body), {
      status: next.status ?? 200,
      headers: { "content-type": "application/json" },
    });
  });
}

describe("GoogleOAuthImport (Prompt 77)", () => {
  beforeEach(() => {
    nav.params = new URLSearchParams();
    nav.replace.mockClear();
    toast.success.mockClear();
    toast.error.mockClear();
    toast.info.mockClear();
  });

  it("returns a single location to a review step and saves nothing on its own", async () => {
    nav.params = new URLSearchParams("oauth_code=abc&oauth_state=s");
    global.fetch = mockFetch([{ body: { connection: null } }, { body: single }, { body: { connection: null } }]) as never;
    const onImport = vi.fn();
    render(<GoogleOAuthImport onProfileImported={onImport} currentProfile={{}} />);
    expect(await screen.findByText("Review your Google Business Profile")).toBeTruthy();
    expect(onImport).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: /Pull selected into Blueprint/ }));
    expect(onImport).toHaveBeenCalledTimes(1);
    expect(onImport.mock.calls[0][0]).toMatchObject({ brokerage: "Example Realty", phone: "555-0100" });
  });

  it("asks which location to import when the account has several", async () => {
    nav.params = new URLSearchParams("oauth_code=abc&oauth_state=s");
    const pick = {
      success: true,
      mode: "pick",
      accountEmail: "owner@example.test",
      locations: [
        { name: "accounts/1/locations/2", title: "Office A", address: "1 Main St" },
        { name: "accounts/1/locations/3", title: "Office B", address: "2 Oak Ave" },
      ],
    };
    global.fetch = mockFetch([{ body: { connection: null } }, { body: pick }, { body: { connection: null } }]) as never;
    render(<GoogleOAuthImport onProfileImported={vi.fn()} currentProfile={{}} />);
    expect(await screen.findByText("Choose the location to import")).toBeTruthy();
    expect(screen.getByText("Office B")).toBeTruthy();
  });

  it("names the account when it has no Business Profile locations", async () => {
    nav.params = new URLSearchParams("oauth_code=abc&oauth_state=s");
    global.fetch = mockFetch([
      { body: { connection: null } },
      {
        status: 404,
        body: {
          error: "The Google account owner@example.test has a Business Profile account but no locations on it.",
          code: "NO_GOOGLE_LOCATIONS",
        },
      },
      { body: { connection: null } },
    ]) as never;
    render(<GoogleOAuthImport onProfileImported={vi.fn()} currentProfile={{}} />);
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(toast.error.mock.calls[0][0]).toContain("owner@example.test");
  });

  it("shows the connected account and offers Refresh and Disconnect", async () => {
    global.fetch = mockFetch([
      {
        body: {
          connection: {
            connected: true,
            accountEmail: "owner@example.test",
            locationName: "accounts/1/locations/2",
            locationTitle: "Example Realty",
            connectedAt: "2026-12-08T00:00:00.000Z",
          },
        },
      },
    ]) as never;
    render(<GoogleOAuthImport onProfileImported={vi.fn()} currentProfile={{}} />);
    expect(await screen.findByText("Refresh from Google")).toBeTruthy();
    expect(screen.getByText("Disconnect")).toBeTruthy();
    expect(screen.getByTestId("google-connected-summary").textContent).toContain("owner@example.test");
  });

  it("does not overwrite a saved value on its own: conflicts start unticked", async () => {
    nav.params = new URLSearchParams("oauth_code=abc&oauth_state=s");
    global.fetch = mockFetch([{ body: { connection: null } }, { body: single }, { body: { connection: null } }]) as never;
    const onImport = vi.fn();
    render(<GoogleOAuthImport onProfileImported={onImport} currentProfile={{ phone: "555-9999" }} />);
    await screen.findByText("Review your Google Business Profile");
    expect(screen.getByText(/Differs from your Blueprint/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: /Pull selected into Blueprint/ }));
    expect(onImport.mock.calls[0][0]).not.toHaveProperty("phone");
    expect(onImport.mock.calls[0][0]).toHaveProperty("brokerage");
  });

  it("completes a return kept while billing was pending, without a code in the URL", async () => {
    nav.params = new URLSearchParams("google_return=1");
    const pendingCalls: string[] = [];
    global.fetch = vi.fn(async (url: string) => {
      pendingCalls.push(String(url));
      if (String(url).includes("pending=1")) {
        return new Response(JSON.stringify(single), { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response(JSON.stringify({ connection: null }), { status: 200, headers: { "content-type": "application/json" } });
    }) as never;
    render(<GoogleOAuthImport onProfileImported={vi.fn()} currentProfile={{}} />);
    expect(await screen.findByText("Review your Google Business Profile")).toBeTruthy();
    expect(pendingCalls.some((u) => u.includes("pending=1"))).toBe(true);
    expect(pendingCalls.every((u) => !u.includes("oauth_code") && !u.includes("code="))).toBe(true);
  });
});
