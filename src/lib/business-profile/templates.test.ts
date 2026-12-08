import { describe, expect, it } from "vitest";
import { EMPTY_BUSINESS_PROFILE, type BusinessProfileContent } from "@/types/business-profile";
import { businessProfileCompleteness } from "./compile";
import { blueprintRecall } from "./recall";
import { templateFields } from "./templates";

const artisanLike = {
  ...EMPTY_BUSINESS_PROFILE,
  agentName: "Dana Realtor",
  brokerage: "Marr & Caruso",
  licenseStates: "CT, MA",
  phone: "203-555-0100",
  serviceAreas: "Stamford, Darien",
  services: ["buyers"] as BusinessProfileContent["services"],
  website: "https://example.com",
  brokerageDisclosure: "Jane Agent, Keller Williams — Lic# 1234567",
  testimonials: "“Jane sold our home in 6 days over asking.” — The Rivers family",
  scripts: "Cold-call opener: Hi, this is Jane with Keller Williams. I noticed...",
  vendors: "Lender: Sam at Rate Inc. · Inspector: Ace Home Inspections",
  bio: "11 years serving Essex County. Top 1% in Maplewood. Known for…",
  logoUrl: "https://yourcdn.com/artisan.png",
};

describe("Prompt 70 B4/B1", () => {
  it("flags every starter field from the Artisan audit", () => {
    expect(templateFields(artisanLike).sort()).toEqual(["bio", "brokerageDisclosure", "logoUrl", "scripts", "testimonials", "vendors"].sort());
  });

  it("template bio can't complete the profile", () => {
    expect(businessProfileCompleteness({ ...artisanLike, priceRanges: "" })).toBeLessThan(100);
  });

  it("Zack recall answers from the Blueprint with real values only", () => {
    const a = blueprintRecall(artisanLike)!;
    expect(a).toMatch(/Business Blueprint/);
    expect(a).toMatch(/Marr & Caruso/);
    expect(a).toMatch(/CT, MA/);
    expect(a).not.toMatch(/Keller Williams|Rate Inc|Essex County/);
  });
});

describe("Prompt 71 — starter variants and honest meter", () => {
  it("catches the live Artisan variants", () => {
    const live = {
      ...EMPTY_BUSINESS_PROFILE,
      brokerageDisclosure: "Jane Agent, Keller Williams - Lic # 1234567",
      testimonials: '"Jane sold our home in 6 days over asking." - The Rivers family',
      scripts: "Hi, this is Jane with Keller Williams. I noticed your home…",
      vendors: "Sam at Rate Inc · Ace Home Inspections",
    };
    expect(templateFields(live).sort()).toEqual(["brokerageDisclosure", "scripts", "testimonials", "vendors"]);
  });

  it("never reads 100% while starter content remains, and moves when replaced", () => {
    const full = { ...artisanLike, priceRanges: "$500k–$2M" };
    expect(businessProfileCompleteness(full)).toBeLessThan(100);
    const cleaned = { ...full, brokerageDisclosure: "", testimonials: "", scripts: "", vendors: "", bio: "Real bio.", logoUrl: "" };
    expect(businessProfileCompleteness(cleaned)).toBe(100);
  });
});

describe("Prompt 72 — provenance flag", () => {
  it("a stored starter flag marks the field even when text doesn't match", () => {
    const p = { ...EMPTY_BUSINESS_PROFILE, bio: "Some seeded copy we shipped", starterFields: ["bio"] };
    expect(templateFields(p)).toContain("bio");
  });
  it("an emptied flagged field is not flagged", () => {
    const p = { ...EMPTY_BUSINESS_PROFILE, bio: "", starterFields: ["bio"] };
    expect(templateFields(p)).not.toContain("bio");
  });
});
