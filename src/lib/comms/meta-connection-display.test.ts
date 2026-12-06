import { describe, expect, it } from "vitest";
import { metaConnectionDisplay } from "./meta-connection-display";

describe("Meta connection card visibility", () => {
  it("explains missing agency setup instead of hiding the Meta card", () => {
    expect(metaConnectionDisplay(false, false)).toBe("not_configured");
    expect(metaConnectionDisplay(true, false)).toBe("not_configured");
  });

  it("shows the normal card only when the agency enabled the feature", () => {
    expect(metaConnectionDisplay(true, true)).toBe("connect");
    expect(metaConnectionDisplay(false, true)).toBe("hidden");
    expect(metaConnectionDisplay(false, null)).toBe("hidden");
  });
});
