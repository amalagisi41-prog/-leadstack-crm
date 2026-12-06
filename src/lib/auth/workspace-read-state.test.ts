import { describe, expect, it } from "vitest";
import { workspaceReadErrorState } from "./workspace-read-state";

describe("workspace read failures", () => {
  it("treats Firestore permission denial as no access, never as deletion", () => {
    expect(workspaceReadErrorState("permission-denied")).toBe("no-access");
  });

  it("keeps transient and unknown read failures out of the removed state", () => {
    expect(workspaceReadErrorState("unavailable")).toBe("unavailable");
    expect(workspaceReadErrorState("unknown")).toBe("unavailable");
  });
});
