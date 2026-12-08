import { describe, expect, it } from "vitest";
import { compileBusinessProfilePrompt } from "./compile";
import { EMPTY_BUSINESS_PROFILE } from "@/types/business-profile";

describe("cleared brand voice (Prompt 76B §3)", () => {
  it("omits the Brand voice line when no voice is chosen", () => {
    const out = compileBusinessProfilePrompt({ ...EMPTY_BUSINESS_PROFILE, agentName: "Test Agent", brandVoice: "" }) ?? "";
    expect(out).not.toContain("Brand voice");
  });
  it("keeps the chosen voice label", () => {
    const out = compileBusinessProfilePrompt({ ...EMPTY_BUSINESS_PROFILE, agentName: "Test Agent", brandVoice: "friendly" }) ?? "";
    expect(out).toContain("Brand voice: Friendly");
  });
});
