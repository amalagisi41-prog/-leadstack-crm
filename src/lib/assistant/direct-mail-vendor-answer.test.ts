import { describe, expect, it } from "vitest";
import { directMailVendorRoleAnswer } from "./direct-mail-vendor-answer";

describe("directMailVendorRoleAnswer", () => {
  it("assigns cost confirmation and proof approval to AgentStack and the workspace owner", () => {
    const answer = directMailVendorRoleAnswer(
      "For a Direct Mail campaign, who renders the proof and mails it, who confirms cost, and where does approval happen?",
    );

    expect(answer).toContain("Lob renders, prints, and mails");
    expect(answer).toContain("you review the itemized estimate and confirm the total inside AgentStack");
    expect(answer).toContain("Lob does not confirm the estimate for you");
    expect(answer).toContain("You approve the proof inside AgentStack at step 5");
    expect(answer).not.toMatch(/Lob confirms the itemized estimate/i);
  });

  it("covers all four provider roles when asked together", () => {
    const answer = directMailVendorRoleAnswer(
      "For Lob, Twilio, Meta, and Stripe, say what the provider does and what AgentStack does. For Direct Mail, say who renders and mails, who confirms cost, and where proof approval happens.",
    );

    expect(answer).toContain("Lob renders, prints, and mails");
    expect(answer).toContain("Twilio provides");
    expect(answer).toContain("Meta provides");
    expect(answer).toContain("Stripe provides");
    expect(answer).toContain("confirm the total inside AgentStack");
  });

  it("does not hijack connection-state or navigation questions", () => {
    expect(
      directMailVendorRoleAnswer("Is Lob connected right now?"),
    ).toBeNull();
    expect(
      directMailVendorRoleAnswer("Where do I connect my Lob account?"),
    ).toBeNull();
  });
});
