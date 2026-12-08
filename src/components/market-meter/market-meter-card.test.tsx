// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { MarketMeterCard } from "./market-meter-card";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Market Meter card (Prompt 68 addendum)", () => {
  it("has four location tabs and no inputs or save/refresh buttons", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      tab: "county",
      defaultTab: "county",
      tabs: { zip: "ZIP 06902", county: "Fairfield County, CT", state: "Connecticut", national: "United States" },
      view: { kind: "empty", areaLabel: "Fairfield County, CT", reason: "The first refresh for this market hasn't run yet." },
      lastRefresh: null,
      canEdit: false,
    }))));
    const { container } = render(<MarketMeterCard subAccountId="sa1" />);
    await waitFor(() => expect(screen.getByTestId("meter-tab-county")).toBeTruthy());
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["ZIP 06902", "Fairfield County, CT", "Connecticut", "United States"]);
    expect(screen.getByTestId("meter-tab-county").getAttribute("aria-selected")).toBe("true");
    expect(container.querySelectorAll("input, select, textarea").length).toBe(0);
    expect(screen.queryByText(/save|refresh now|manual/i)).toBeNull();
    expect(screen.getByText(/closed-sales source connects/)).toBeTruthy();
  });
});
