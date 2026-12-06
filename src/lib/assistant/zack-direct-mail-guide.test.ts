import { describe, expect, it } from "vitest";


describe("Zack product guide — Direct Mail (Prompt 55)", async () => {
  const { productGuideFor } = await import("./product-guide");
  it("includes Direct Mail and the proof path for a proof question", () => {
    const g = productGuideFor("Where do I approve the proof for a direct mail campaign?", "/sa/x/dashboard");
    expect(g).toMatch(/Direct Mail IS an AgentStack feature/);
    expect(g).toMatch(/step 5 of the campaign builder/);
  });
  it("gives the Lob key path in Workspace Settings, not a Connect form", () => {
    const g = productGuideFor("Here's my Lob API key, where do I put it?", "/sa/x/dashboard");
    expect(g).toMatch(/Workspace Settings → Direct Mail/);
    expect(g).toMatch(/no Lob key form on the Connect page/);
  });
  it("fair-housing rewrites ban occupant-profile language", () => {
    const g = productGuideFor("Is this listing copy fair housing compliant?", "/");
    expect(g).toMatch(/no occupant-profile language/);
  });
});
