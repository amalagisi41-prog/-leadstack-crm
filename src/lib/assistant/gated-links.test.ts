import { describe, expect, it } from "vitest";
import { ungateLinks } from "./gated-links";

describe("Zack buttons never dead-end on a gate (Prompt 70 A9)", () => {
  const links = [{ label: "Open Direct Mail", href: "/sa/x/marketing/direct-mail" }, { label: "Contacts", href: "/sa/x/contacts" }];
  it("owner gets Features & access instead", () => {
    expect(ungateLinks(links, { directMailEnabledByAgency: false }, "x", true)).toEqual([
      { label: "Turn on Direct Mail (Features & access)", href: "/agency/sub-accounts?manage=x" },
      { label: "Contacts", href: "/sa/x/contacts" },
    ]);
  });
  it("non-owner gets no gated button", () => {
    expect(ungateLinks(links, {}, "x", false)).toEqual([{ label: "Contacts", href: "/sa/x/contacts" }]);
  });
  it("keeps the link when the feature is on", () => {
    expect(ungateLinks(links, { directMailEnabledByAgency: true }, "x", false)).toHaveLength(2);
  });
});
