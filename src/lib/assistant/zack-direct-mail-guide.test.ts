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

describe("Prompt 64: general information reaches the model", () => {
  it("includes the general-information rule for a HUD question and a footer-logo question", async () => {
    const { productGuideFor } = await import("./product-guide");
    const hud = productGuideFor("Under the Fair Housing Act, what does HUD say about advertising a rental as 'adults only'?", "/");
    expect(hud).toMatch(/General information is answerable/);
    expect(hud).toMatch(/3604\(c\)/);
    const logos = productGuideFor("What logos are mandatory in the footer of a real estate website?", "/");
    expect(logos).toMatch(/Equal Housing Opportunity/);
    expect(logos).toMatch(/Media Library/);
  });
});
