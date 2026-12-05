import { createHmac } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { validateRateCard, pieceRate } from "./rate-card";
import { computeVariance, estimateCampaignCost, totalsMatch } from "./cost";
import { breakEvenVolume, checkCaps, usageBuckets } from "./caps";
import { shouldAdvance, statusForLobEvent } from "./status";
import { parseUsAddress, suppressionKey } from "./address";
import {
  MAIL_TEMPLATES,
  MAIL_TEMPLATE_KEYS,
  missingRequired,
  renderPreview,
  templateVariables,
} from "./templates";
import { screenMailCopy } from "./screen";
import {
  attributedLandingUrl,
  mintPieceToken,
  verifyLobSignature,
  verifyPieceToken,
} from "./tokens";
import type { DirectMailRateCard } from "@/types/direct-mail";

// Synthetic fixture figures. These are NOT Lob's prices — real prices live
// only in the operator-maintained rate-card config, never in code or tests.
const CARD: DirectMailRateCard = {
  source: "fixture",
  effectiveDate: "2000-01-01",
  salesTaxOnPieces: false,
  tiers: {
    developer: {
      perPiece: { postcard_4x6: 1.11, letter_bw: 2.22 },
      monthlyMailingCap: 100,
      annualMailingCap: 1000,
      avIncludedPerMonth: 10,
      avOveragePerRequest: 0.1,
      monthlySubscription: 0,
    },
  },
};

describe("rate card", () => {
  it("accepts a well-formed card and reads a rate", () => {
    const v = validateRateCard(CARD);
    expect(v.ok).toBe(true);
    if (v.ok) expect(pieceRate(v.card, "developer", "postcard_4x6")).toBe(1.11);
    expect(pieceRate(CARD, "startup", "postcard_4x6")).toBeNull();
  });
  it("reports every problem", () => {
    const v = validateRateCard({ tiers: { bogus: {}, developer: { perPiece: { postcard_4x6: -1 } } } });
    expect(v.ok).toBe(false);
    if (!v.ok) {
      expect(v.errors.join(" ")).toMatch(/source/);
      expect(v.errors.join(" ")).toMatch(/effectiveDate/);
      expect(v.errors.join(" ")).toMatch(/Unknown tier "bogus"/);
      expect(v.errors.join(" ")).toMatch(/positive number/);
    }
  });
});

describe("cost estimate", () => {
  it("itemizes pieces and address verification separately", () => {
    const r = estimateCampaignCost({
      card: CARD,
      tier: "developer",
      format: "postcard_4x6",
      quantity: 25,
      verifications: 25,
      verificationsUsedThisMonth: 0,
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const [pieces, av] = r.estimate.lines;
    expect(pieces).toMatchObject({ quantity: 25, unitPrice: 1.11, amount: 27.75 });
    expect(av.label).toBe("Address verification");
    expect(av.amount).toBe(1.5); // 15 billable × 0.10
    expect(r.estimate.total).toBe(29.25);
    expect(r.estimate.lines.some((l) => l.label === "Sales tax")).toBe(false);
  });
  it("shows verification covered by the allowance as a zero line, never buried", () => {
    const r = estimateCampaignCost({
      card: CARD,
      tier: "developer",
      format: "letter_bw",
      quantity: 3,
      verifications: 3,
      verificationsUsedThisMonth: 2,
    });
    if (!r.ok) throw new Error(r.error);
    expect(r.estimate.lines[1]).toMatchObject({ amount: 0 });
    expect(r.estimate.total).toBe(6.66);
  });
  it("adds a sales tax line only when the card says Lob applies it", () => {
    const r = estimateCampaignCost({
      card: { ...CARD, salesTaxOnPieces: true },
      tier: "developer",
      format: "postcard_4x6",
      quantity: 1,
      verifications: 0,
      verificationsUsedThisMonth: 0,
    });
    if (!r.ok) throw new Error(r.error);
    expect(r.estimate.lines.map((l) => l.label)).toEqual(["4x6 postcard, First Class", "Sales tax"]);
  });
  it("refuses to estimate without a rate rather than guessing", () => {
    const r = estimateCampaignCost({
      card: CARD,
      tier: "startup",
      format: "postcard_4x6",
      quantity: 1,
      verifications: 0,
      verificationsUsedThisMonth: 0,
    });
    expect(r.ok).toBe(false);
  });
  it("computes variance in cents", () => {
    expect(computeVariance(10.1, 10)).toBeCloseTo(0.1);
    expect(computeVariance(10, null)).toBeNull();
    expect(totalsMatch(0.1 + 0.2, 0.3)).toBe(true);
  });
});

describe("caps", () => {
  const rates = { monthlyMailingCap: 100, annualMailingCap: 1000 };
  it("is ok well under the cap", () => {
    expect(checkCaps(rates, { sentThisMonth: 10, sentThisYear: 10 }, 10).level).toBe("ok");
  });
  it("warns at 80% of the monthly cap", () => {
    expect(checkCaps(rates, { sentThisMonth: 70, sentThisYear: 70 }, 10).level).toBe("warn");
  });
  it("blocks anything that would pass the monthly or annual cap", () => {
    expect(checkCaps(rates, { sentThisMonth: 95, sentThisYear: 95 }, 6).level).toBe("block");
    expect(checkCaps(rates, { sentThisMonth: 0, sentThisYear: 999 }, 2).level).toBe("block");
    expect(checkCaps(rates, { sentThisMonth: 90, sentThisYear: 90 }, 10).level).toBe("warn");
  });
  it("break-even and UTC buckets", () => {
    expect(breakEvenVolume(1.0, 0.5, 100)).toBe(200);
    expect(breakEvenVolume(0.5, 0.5, 100)).toBeNull();
    expect(usageBuckets(new Date("2026-12-31T23:30:00-05:00"))).toEqual({ month: "2027-01", year: "2027" });
  });
});

describe("status timeline", () => {
  it("maps Lob events and never maps mailed", () => {
    expect(statusForLobEvent("postcard.created")).toBe("submitted");
    expect(statusForLobEvent("letter.rendered_pdf")).toBe("rendered");
    expect(statusForLobEvent("postcard.in_local_area")).toBe("in_transit");
    expect(statusForLobEvent("postcard.processed_for_delivery")).toBe("in_transit");
    expect(statusForLobEvent("letter.delivered")).toBe("delivered");
    expect(statusForLobEvent("postcard.returned_to_sender")).toBe("returned");
    expect(statusForLobEvent("postcard.re-routed")).toBe("returned");
    expect(statusForLobEvent("letter.failed")).toBe("failed");
    expect(statusForLobEvent("postcard.mailed")).toBeNull();
    expect(statusForLobEvent("check.delivered")).toBeNull();
  });
  it("only moves forward", () => {
    expect(shouldAdvance("submitted", "rendered")).toBe(true);
    expect(shouldAdvance("delivered", "in_transit")).toBe(false);
    expect(shouldAdvance("in_transit", "rendered")).toBe(false);
    expect(shouldAdvance("failed", "delivered")).toBe(false);
  });
});

describe("addresses", () => {
  it("parses common US shapes", () => {
    const a = parseUsAddress("123 Main St, Hartford, CT 06103");
    expect(a).toEqual({ ok: true, address: { line1: "123 Main St", line2: undefined, city: "Hartford", state: "CT", zip: "06103" } });
    const b = parseUsAddress("45 Elm Road\nUnit 4\nWest Hartford, CT 06107-1234");
    expect(b.ok && b.address).toMatchObject({ line1: "45 Elm Road", line2: "Unit 4", city: "West Hartford", zip: "06107-1234" });
  });
  it("skips what it cannot read", () => {
    expect(parseUsAddress("").ok).toBe(false);
    expect(parseUsAddress("Hartford CT").ok).toBe(false);
    expect(parseUsAddress("Main St, Hartford, ZZ 06103").ok).toBe(false);
  });
  it("suppression keys survive formatting differences", () => {
    expect(suppressionKey({ line1: "123 Main Street", line2: "Apt 2", zip: "06103-1111" })).toBe(
      suppressionKey({ line1: "123 MAIN ST.", line2: "unit 2", zip: "06103" }),
    );
    expect(suppressionKey({ line1: "123 Main St", zip: "06103" })).not.toBe(
      suppressionKey({ line1: "125 Main St", zip: "06103" }),
    );
  });
});

describe("templates", () => {
  const vars = {
    recipient_name: "Pat Lee",
    property_address: "12 Oak Ln",
    sold_price: "$500,000",
    photo_url: "https://example.com/p.jpg",
    agent_name: "Agent",
    brokerage: "Brokerage",
    agent_phone: "555-0100",
    agent_website: "example.com",
    offer_line: "I'd be glad to prepare a free options review.",
    brokerage_disclosure: "Licensed in CT.",
  };
  it("every template's own copy passes the Fair Housing screen", () => {
    for (const key of MAIL_TEMPLATE_KEYS) {
      expect(screenMailCopy(MAIL_TEMPLATES[key], vars).matchedPhrases, key).toEqual([]);
    }
  });
  it("flags operator copy that fails the screen instead of sending it", () => {
    const r = screenMailCopy(MAIL_TEMPLATES.seller_farm_postcard, {
      ...vars,
      offer_line: "Perfect for young professionals, no kids allowed.",
    });
    expect(r.blocked).toBe(true);
    expect(r.matchedPhrases.length).toBeGreaterThan(0);
  });
  it("escapes merge values like Handlebars", () => {
    expect(renderPreview("<p>{{recipient_name}}</p>", { recipient_name: "<b>x</b>" })).toBe(
      "<p>&lt;b&gt;x&lt;/b&gt;</p>",
    );
  });
  it("requires and declares the right fields", () => {
    expect(missingRequired(MAIL_TEMPLATES.just_sold_postcard, { agent_name: "A" })).toContain("sold_price");
    for (const key of MAIL_TEMPLATE_KEYS) {
      for (const v of templateVariables(MAIL_TEMPLATES[key])) {
        expect(Object.keys(vars), `${key} uses ${v}`).toContain(v);
      }
    }
  });
  it("contains no platform identity", () => {
    for (const key of MAIL_TEMPLATE_KEYS) {
      const t = MAIL_TEMPLATES[key];
      expect([t.front, t.back, t.file].join(" ")).not.toMatch(/agentstack/i);
    }
  });
});

describe("tokens", () => {
  const prev = process.env.AUTOMATIONS_TOKEN_SECRET;
  beforeEach(() => {
    process.env.AUTOMATIONS_TOKEN_SECRET = "test-secret-at-least-16-chars";
  });
  afterEach(() => {
    process.env.AUTOMATIONS_TOKEN_SECRET = prev;
  });
  it("round-trips and rejects tampering", () => {
    const t = mintPieceToken("sa1", "camp1", "c1")!;
    expect(verifyPieceToken(t)).toEqual({ subAccountId: "sa1", campaignId: "camp1", contactId: "c1" });
    expect(verifyPieceToken(t.replace("sa1", "sa2"))).toBeNull();
    expect(verifyPieceToken("garbage")).toBeNull();
  });
  it("verifies Lob signatures with timestamp tolerance", () => {
    const body = JSON.stringify({ id: "evt_1" });
    const ts = "1700000000000";
    const sig = createHmac("sha256", "whsec").update(`${ts}.${body}`).digest("hex");
    expect(verifyLobSignature({ rawBody: body, signature: sig, timestamp: ts, secret: "whsec", nowMs: 1700000000000 })).toBe(true);
    expect(verifyLobSignature({ rawBody: body + " ", signature: sig, timestamp: ts, secret: "whsec", nowMs: 1700000000000 })).toBe(false);
    expect(verifyLobSignature({ rawBody: body, signature: sig, timestamp: ts, secret: "whsec", nowMs: 1700000000000 + 6 * 60 * 1000 })).toBe(false);
  });
  it("builds an attributed landing URL", () => {
    const u = attributedLandingUrl("https://cpg.example.com/sold/12-oak?x=1", "DM-2026-0001", "tok");
    expect(u).toContain("utm_campaign=DM-2026-0001");
    expect(u).toContain("x=1");
    expect(attributedLandingUrl("javascript:alert(1)", "c", "t")).toBeNull();
  });
});

describe("no hard-coded prices in app code", () => {
  it("direct-mail source files contain no dollar figures", () => {
    const roots = ["src/lib/direct-mail", "src/components/direct-mail", "src/app/api/sub-accounts/[id]/direct-mail"];
    const offenders: string[] = [];
    const walk = (dir: string) => {
      let entries: string[] = [];
      try {
        entries = readdirSync(dir);
      } catch {
        return;
      }
      for (const e of entries) {
        const p = join(dir, e);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(ts|tsx)$/.test(e) && !e.endsWith(".test.ts")) {
          if (/\$\s?\d+\.\d{2}/.test(readFileSync(p, "utf8"))) offenders.push(p);
        }
      }
    };
    roots.forEach(walk);
    expect(offenders).toEqual([]);
  });
});

describe("templates use CSS Lob's renderer supports", async () => {
  const mod = await import("./templates");
  const html = JSON.stringify(mod);
  it("never uses the inset shorthand (Lob drops it, leaving zero-size boxes)", () => {
    expect(html).not.toMatch(/inset\s*:/);
  });
  it("never uses the background center/cover shorthand (the photo silently vanishes)", () => {
    expect(html).not.toMatch(/\/\s*cover/);
  });
});
