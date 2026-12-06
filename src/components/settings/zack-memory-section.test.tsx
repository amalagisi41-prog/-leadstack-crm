import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ZackMemorySection } from "./zack-memory-section";

vi.mock("@/context/sub-account-context", () => ({
  useSubAccount: () => ({ subAccountId: "sa1" }),
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

describe("ZackMemorySection history", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          entries: [
            {
              id: "memory-1",
              category: "market",
              fact: "My farm is Stamford and Darien",
              source: { type: "user_stated", via: "settings" },
              createdAt: "2026-12-01T10:00:00.000Z",
              updatedAt: "2026-12-05T10:00:00.000Z",
              history: [
                {
                  fact: "My farm is Stamford",
                  category: "market",
                  source: { type: "user_stated", via: "chat" },
                  replacedAt: "2026-12-04T10:00:00.000Z",
                },
              ],
            },
          ],
        }),
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("expands prior values with category, source, and replacement timestamp", async () => {
    const user = userEvent.setup();
    render(<ZackMemorySection />);

    const history = await screen.findByText("View 1 earlier version");
    await user.click(history);

    expect(screen.getByText("My farm is Stamford")).toBeInTheDocument();
    expect(screen.getByText(/Market & farm · You told Zack · Replaced/)).toBeInTheDocument();
  });
});
