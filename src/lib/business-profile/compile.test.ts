import { describe, expect, it } from "vitest";
import {
  compileBusinessProfilePrompt,
  businessProfileCompleteness,
} from "./compile";
import {
  EMPTY_BUSINESS_PROFILE,
  type BusinessProfileContent,
} from "@/types/business-profile";

function make(over: Partial<BusinessProfileContent>): BusinessProfileContent {
  return { ...EMPTY_BUSINESS_PROFILE, ...over };
}

describe("compileBusinessProfilePrompt", () => {
  it("returns null for an untouched profile (defaults alone don't count)", () => {
    // EMPTY defaults compliance booleans on + an opt-out line + a brand
    // voice — none of which the operator actually typed. An untouched
    // profile must NOT inject a near-empty block into every AI turn.
    expect(compileBusinessProfilePrompt(EMPTY_BUSINESS_PROFILE)).toBeNull();
  });

  it("includes identity + market fields when present", () => {
    const out = compileBusinessProfilePrompt(
      make({
        agentName: "Dana Smith",
        brokerage: "KW Metro",
        serviceAreas: "Maplewood, Millburn",
        services: ["buyers", "first_time_buyers"],
      }),
    );
    expect(out).toContain("AGENT BUSINESS PROFILE");
    expect(out).toContain("Dana Smith");
    expect(out).toContain("KW Metro");
    expect(out).toContain("Maplewood, Millburn");
    // Service ids map to human labels.
    expect(out).toContain("Buyers");
    expect(out).toContain("First-time buyers");
  });

  it("emits compliance guardrails when toggled on", () => {
    const out = compileBusinessProfilePrompt(
      make({ agentName: "X", fairHousing: true, noLegalTaxAdvice: true }),
    );
    expect(out).toContain("Fair Housing");
    expect(out).toContain("legal, tax, or financial advice");
  });

  it("omits blank fields entirely (no empty labels)", () => {
    const out = compileBusinessProfilePrompt(make({ agentName: "X" }))!;
    expect(out).not.toContain("Brokerage:");
    expect(out).not.toContain("Website:");
  });

  it("includes only complete FAQ pairs", () => {
    const out = compileBusinessProfilePrompt(
      make({
        agentName: "X",
        faqs: [
          { q: "Free valuation?", a: "Yes, always free." },
          { q: "Incomplete", a: "" },
        ],
      }),
    )!;
    expect(out).toContain("Free valuation?");
    expect(out).toContain("Yes, always free.");
    expect(out).not.toContain("Incomplete");
  });

  it("includes buyer/seller process, objections, and documents", () => {
    const out = compileBusinessProfilePrompt(
      make({
        agentName: "X",
        buyerProcess: "We start with a quick call.",
        sellerProcess: "We start with a free valuation.",
        listingCopyStyle: "Warm and specific.",
        objections: [
          { objection: "Waiting for rates to drop", response: "Here's what waiting costs." },
          { objection: "Incomplete", response: "" },
        ],
        documents: [
          { label: "Pre-listing checklist", url: "https://x.com/checklist.pdf" },
          { label: "Incomplete", url: "" },
        ],
      }),
    )!;
    expect(out).toContain("We start with a quick call.");
    expect(out).toContain("We start with a free valuation.");
    expect(out).toContain("Warm and specific.");
    expect(out).toContain("Waiting for rates to drop");
    expect(out).toContain("Here's what waiting costs.");
    expect(out).toContain("Pre-listing checklist");
    expect(out).toContain("https://x.com/checklist.pdf");
    expect(out).not.toContain("Incomplete");
  });

  it("includes real scripts but never the starter script (Prompt 70 B2/B4)", () => {
    const real = compileBusinessProfilePrompt(make({ agentName: "X", scripts: "Open with: Thanks for reaching out about the listing." }))!;
    expect(real).toContain("Approved scripts: Open with");
    const starter = compileBusinessProfilePrompt(make({ agentName: "X", scripts: "Cold-call opener: Hi, this is Jane with Keller Williams. I noticed..." }))!;
    expect(starter).not.toContain("Hi, this is Jane");
  });

  it("includes license number and title, and drops template values", () => {
    const out = compileBusinessProfilePrompt(make({ agentName: "Dana Real", licenseNumber: "RES.0812345", title: "Broker", brokerageDisclosure: "Jane Agent, Keller Williams — Lic# 1234567" }))!;
    expect(out).toContain("License number: RES.0812345");
    expect(out).toContain("Professional title: Broker");
    expect(out).not.toContain("Lic# 1234567");
  });

  it("includes brand DNA, ordered right after identity and before market", () => {
    const out = compileBusinessProfilePrompt(
      make({
        agentName: "X",
        clientExperience: "Calm and confident.",
        idealClientProfile: "First-time buyers in Fairfield County.",
        clientPromise: "Same-day response, always.",
        serviceAreas: "Maplewood",
      }),
    )!;
    expect(out).toContain("Calm and confident.");
    expect(out).toContain("First-time buyers in Fairfield County.");
    expect(out).toContain("Same-day response, always.");
    expect(out.indexOf("Agent: X")).toBeLessThan(out.indexOf("Calm and confident."));
    expect(out.indexOf("Calm and confident.")).toBeLessThan(
      out.indexOf("Service areas: Maplewood"),
    );
  });
});

describe("businessProfileCompleteness", () => {
  it("scores 0 for an empty profile", () => {
    expect(businessProfileCompleteness(EMPTY_BUSINESS_PROFILE)).toBe(0);
  });

  it("scores 100 when all weighted fields are filled", () => {
    const full = make({
      agentName: "Jane",
      brokerage: "KW",
      email: "j@x.com",
      serviceAreas: "Maplewood",
      services: ["buyers"],
      bio: "Experienced local agent.",
      website: "https://example.com",
      brokerageDisclosure: "Licensed brokerage disclosure text.",
    });
    expect(businessProfileCompleteness(full)).toBe(100);
  });

  it("counts phone OR email for the contact check", () => {
    const withPhone = make({ phone: "555" });
    const withEmail = make({ email: "a@b.com" });
    expect(businessProfileCompleteness(withPhone)).toBe(
      businessProfileCompleteness(withEmail),
    );
  });

  it("does not count compliance defaults as completed work", () => {
    // One of eight launch-essential fields is filled: 13%.
    expect(businessProfileCompleteness(make({ agentName: "Jordan Rivera" }))).toBe(13);
  });
});
