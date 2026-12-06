import { describe, expect, it } from "vitest";
import { a2pTrackFor, checkCompleteness, checkSamples, draftFromStored, maskEin, normalizeEin, smsSegments, a2pSummary } from "./registration";

const full = {
  businessLegalName: "Jane Doe Realty LLC", entityType: "llc", einSet: true, einLast4: "6789",
  street: "1 Main St", city: "Springfield", state: "CT", zip: "06001",
  websiteUrl: "https://example.com", supportEmail: "help@example.com", supportPhone: "203-555-0100",
  repFirstName: "Jane", repLastName: "Doe", repEmail: "jane@example.com", repPhone: "2035550101",
  einDocument: { name: "cp575.pdf" }, useCase: "customer_care",
  useCaseSummary: "We reply to buyers and sellers who contacted us about listings and showings.",
  sampleMessages: ["Hi, this is Jane Doe Realty about your showing Saturday. Reply STOP to opt out.", "Jane Doe Realty: your offer was received. Reply HELP for help."],
  optInMethod: "web_form", optInDescription: "Contact form with an unchecked consent box for texts from us.",
  optInEvidenceUrl: "https://example.com/contact", privacyUrl: "https://example.com/privacy", termsUrl: "https://example.com/terms",
  privacyUrlOk: true, termsUrlOk: true,
};

describe("a2p registration", () => {
  it("validates and masks EINs", () => {
    expect(normalizeEin("123456789")).toBe("12-3456789");
    expect(normalizeEin("07-1234567")).toBeNull();
    expect(normalizeEin("1234")).toBeNull();
    expect(maskEin("6789")).toBe("••-•••6789");
  });
  it("counts segments", () => {
    expect(smsSegments("a".repeat(160)).segments).toBe(1);
    expect(smsSegments("a".repeat(161)).segments).toBe(2);
    expect(smsSegments("😀".repeat(71)).unicode).toBe(true);
  });
  it("requires STOP and HELP across samples", () => {
    const r = checkSamples(["Jane Doe Realty: see you at 3pm today at the house."], "Jane Doe Realty");
    expect(r.problems.join(" ")).toMatch(/at least 2/);
    expect(r.problems.join(" ")).toMatch(/opt out/);
  });
  it("is complete only with everything filled", () => {
    expect(checkCompleteness(draftFromStored(full), { hasNumber: true }).complete).toBe(true);
    const c = checkCompleteness(draftFromStored({ ...full, einSet: false }), { hasNumber: false });
    expect(c.complete).toBe(false);
    expect(c.gaps.find((g) => g.step === "business")?.missing).toContain("EIN (tax ID)");
    expect(c.gaps.find((g) => g.step === "number")?.missing.length).toBe(1);
  });
  it("sole proprietors need no EIN", () => {
    const d = draftFromStored({ ...full, entityType: "sole_proprietor", einSet: false, einDocument: null });
    expect(checkCompleteness(d, { hasNumber: true }).complete).toBe(true);
  });
  it("derives the customer track from that customer's entity selection", () => {
    expect(a2pTrackFor("sole_proprietor")).toBe("sole_proprietor");
    expect(a2pTrackFor("llc")).toBe("standard");
  });
  it("summarises empty state honestly", () => {
    expect(a2pSummary(null, false).label).toBe("0 of 3 required sections complete");
  });
});
