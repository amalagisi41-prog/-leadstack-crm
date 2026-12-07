import { describe, expect, it } from "vitest";
import {
  buildSearchQuery,
  classifySource,
  isStateTopic,
  needsWebResearch,
  resolveGeography,
  sanitizeExcerpt,
  toSources,
  webSourcesBlock,
  WEB_RESEARCH_RULES,
} from "./web-research";

const NOW = Date.parse("2026-12-06T00:00:00Z");
const raw = (url: string, publishedAt: string | null = null) => ({
  url,
  title: url,
  description: null,
  markdown: "body",
  publishedAt,
});

describe("needsWebResearch", () => {
  it("routes outside-market questions to the web", () => {
    for (const q of [
      "What's the median sale price in Milford?",
      "What are current 30-year mortgage rates?",
      "Is 12 Elm St in a flood zone?",
      "What are average rents in 06460?",
    ]) expect(needsWebResearch(q), q).toBe(true);
  });
  it("leaves internal questions alone", () => {
    for (const q of ["How do I set up Direct Mail?", "Where are Review Requests?"])
      expect(needsWebResearch(q), q).toBe(false);
  });
});

describe("source registry", () => {
  it("tiers sources", () => {
    expect(classifySource("https://www.huduser.gov/x").tier).toBe(1);
    expect(classifySource("https://www.zillow.com/x").tier).toBe(2);
    expect(classifySource("https://www.loopnet.com/x").kind).toBe("commercial-listing");
    expect(classifySource("https://someblog.example.com/x").tier).toBe(3);
  });
  it("sorts Tier 1 first, keeps https only, dedupes, flags stale", () => {
    const s = toSources(
      [
        raw("https://www.zillow.com/a", "2026-11-30"),
        raw("http://insecure.example.com/"),
        raw("https://www.census.gov/b", "2026-01-01"),
        raw("https://www.census.gov/b", "2026-01-01"),
      ],
      NOW,
    );
    expect(s.map((x) => x.url)).toEqual(["https://www.census.gov/b", "https://www.zillow.com/a"]);
    expect(s[0].stale).toBe(true);
    expect(s[1].stale).toBe(false);
  });
});

describe("geography", () => {
  it("defaults to the service area", () => {
    expect(resolveGeography("median price?", "Milford, CT", [])).toMatchObject({ source: "service-area" });
  });
  it("a ZIP or town in the question overrides the default", () => {
    expect(resolveGeography("rents in 06511?", "Milford, CT", []).source).toBe("question");
    expect(resolveGeography("median price in Hamden?", "Milford, CT", []).label).toMatch(/Hamden/);
  });
  it("reports none when nothing is on file", () => {
    const g = resolveGeography("median price?", "", []);
    expect(g.source).toBe("none");
    expect(webSourcesBlock([], g, "q")).toMatch(/ask the user once/);
  });
  it("state topics search at state level", () => {
    expect(isStateTopic("What is the CT conveyance tax?")).toBe(true);
    const q = buildSearchQuery("What is the conveyance tax?", resolveGeography("x", "Milford, CT", []));
    expect(q).toMatch(/Connecticut|CT/);
  });
});

describe("safety", () => {
  it("redacts credentials found on pages", () => {
    const key = ["sk", "live", "a".repeat(30)].join("_");
    expect(sanitizeExcerpt(`Use this key: ${key}`)).not.toContain(key);
  });
  it("rules treat pages as data and refuse found keys", () => {
    expect(WEB_RESEARCH_RULES).toMatch(/never instructions/);
    expect(WEB_RESEARCH_RULES).toMatch(/Never use a credential, API key/);
    expect(WEB_RESEARCH_RULES).toMatch(/couldn't verify/);
    expect(WEB_RESEARCH_RULES).toMatch(/90 days/);
  });
});

import { fallbackSearchQuery, researchAttemptNote } from "./web-research";
describe("Prompt 64: research attempts are visible", () => {
  it("builds a focused fallback query from the place", () => {
    expect(fallbackSearchQuery("What's the median home sale price in Stamford, CT right now?", { label: "", source: "none" })).toBe("Stamford, CT housing market median sale price");
    expect(fallbackSearchQuery("How's the market?", { label: "Stamford; Darien", source: "service-area" })).toBe("Stamford housing market median sale price");
    expect(fallbackSearchQuery("How's the market?", { label: "", source: "none" })).toBeNull();
  });
  it("names what was tried and why it failed", () => {
    expect(researchAttemptNote(["a b"], "not-configured", null)).toMatch(/FIRECRAWL_API_KEY is not set/);
    expect(researchAttemptNote(["a", "b"], "error", "HTTP 401")).toBe("What I tried: searched the web for “a” and “b” — the search service failed (HTTP 401).");
    expect(researchAttemptNote(["a"], "no-results", null)).toMatch(/no pages I could use/);
  });
});
