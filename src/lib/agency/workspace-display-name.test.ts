import { describe, expect, it } from "vitest";
import { getWorkspaceDisplayName } from "./workspace-display-name";

describe("getWorkspaceDisplayName", () => {
  it("prefers the canonical workspace name over a stale membership label", () => {
    expect(getWorkspaceDisplayName("Main", "Casey's Property Group")).toBe("Casey's Property Group");
  });

  it("uses the membership label when canonical data is unavailable", () => {
    expect(getWorkspaceDisplayName("CPG", undefined)).toBe("CPG");
  });

  it("uses a safe fallback when both names are blank", () => {
    expect(getWorkspaceDisplayName("  ", " ")).toBe("Untitled");
  });
});
