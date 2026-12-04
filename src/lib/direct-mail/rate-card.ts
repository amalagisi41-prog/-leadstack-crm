import type {
  DirectMailRateCard,
  LobTier,
  MailFormat,
  TierRates,
} from "@/types/direct-mail";

/**
 * Rate-card validation. Lob publishes no pricing API, so the operator copies
 * Lob's published figures into `system/directMailRateCard` (editable by the
 * agency owner without a deploy). This module only VALIDATES and READS that
 * config — it deliberately contains no price, so nothing in code, copy, or
 * tests can drift from what Lob actually publishes.
 */

export const LOB_TIERS: LobTier[] = ["developer", "startup", "growth", "enterprise"];
export const MAIL_FORMATS: MailFormat[] = ["postcard_4x6", "letter_bw"];

function finiteNonNeg(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v) && v >= 0;
}

function capOrNull(v: unknown): number | null | undefined {
  if (v === null) return null;
  if (finiteNonNeg(v) && Number.isInteger(v)) return v;
  return undefined;
}

export type RateCardValidation =
  | { ok: true; card: DirectMailRateCard }
  | { ok: false; errors: string[] };

/** Validates an untrusted rate-card payload. Returns every problem at once. */
export function validateRateCard(input: unknown): RateCardValidation {
  const errors: string[] = [];
  if (!input || typeof input !== "object") {
    return { ok: false, errors: ["Rate card must be an object."] };
  }
  const raw = input as Record<string, unknown>;

  const source = typeof raw.source === "string" ? raw.source.trim() : "";
  if (!source) errors.push("source is required (where these figures were copied from).");

  const effectiveDate = typeof raw.effectiveDate === "string" ? raw.effectiveDate.trim() : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate)) {
    errors.push("effectiveDate must be YYYY-MM-DD.");
  }

  if (typeof raw.salesTaxOnPieces !== "boolean") {
    errors.push("salesTaxOnPieces must be true or false.");
  }

  const tiersIn = raw.tiers;
  const tiers: Partial<Record<LobTier, TierRates>> = {};
  if (!tiersIn || typeof tiersIn !== "object") {
    errors.push("tiers is required.");
  } else {
    for (const [tierKey, tierRaw] of Object.entries(tiersIn as Record<string, unknown>)) {
      if (!LOB_TIERS.includes(tierKey as LobTier)) {
        errors.push(`Unknown tier "${tierKey}".`);
        continue;
      }
      if (!tierRaw || typeof tierRaw !== "object") {
        errors.push(`${tierKey}: must be an object.`);
        continue;
      }
      const t = tierRaw as Record<string, unknown>;
      const perPiece: Partial<Record<MailFormat, number>> = {};
      const ppIn = (t.perPiece ?? {}) as Record<string, unknown>;
      for (const [fmt, price] of Object.entries(ppIn)) {
        if (!MAIL_FORMATS.includes(fmt as MailFormat)) {
          errors.push(`${tierKey}: unknown format "${fmt}".`);
        } else if (!finiteNonNeg(price) || price === 0) {
          errors.push(`${tierKey}.${fmt}: price must be a positive number.`);
        } else {
          perPiece[fmt as MailFormat] = price;
        }
      }
      const monthly = capOrNull(t.monthlyMailingCap);
      const annual = capOrNull(t.annualMailingCap);
      if (monthly === undefined) errors.push(`${tierKey}.monthlyMailingCap must be a whole number or null.`);
      if (annual === undefined) errors.push(`${tierKey}.annualMailingCap must be a whole number or null.`);
      if (!finiteNonNeg(t.avIncludedPerMonth) || !Number.isInteger(t.avIncludedPerMonth)) {
        errors.push(`${tierKey}.avIncludedPerMonth must be a whole number.`);
      }
      if (!finiteNonNeg(t.avOveragePerRequest)) {
        errors.push(`${tierKey}.avOveragePerRequest must be a number.`);
      }
      const sub = t.monthlySubscription;
      if (sub !== null && sub !== undefined && !finiteNonNeg(sub)) {
        errors.push(`${tierKey}.monthlySubscription must be a number or null.`);
      }
      tiers[tierKey as LobTier] = {
        perPiece,
        monthlyMailingCap: monthly ?? null,
        annualMailingCap: annual ?? null,
        avIncludedPerMonth: (t.avIncludedPerMonth as number) ?? 0,
        avOveragePerRequest: (t.avOveragePerRequest as number) ?? 0,
        monthlySubscription: finiteNonNeg(sub) ? sub : null,
      };
    }
    if (Object.keys(tiers).length === 0) errors.push("At least one tier is required.");
  }

  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    card: {
      source,
      effectiveDate,
      tiers,
      salesTaxOnPieces: raw.salesTaxOnPieces as boolean,
    },
  };
}

/** The per-piece price for a tier + format, or null when the card lacks it. */
export function pieceRate(
  card: DirectMailRateCard,
  tier: LobTier,
  format: MailFormat,
): number | null {
  return card.tiers[tier]?.perPiece[format] ?? null;
}
