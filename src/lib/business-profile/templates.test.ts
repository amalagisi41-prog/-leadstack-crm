import { describe, expect, it } from "vitest";
import { EMPTY_BUSINESS_PROFILE } from "@/types/business-profile";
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
  services: ["buyers"],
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
