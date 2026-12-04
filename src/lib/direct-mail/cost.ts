import type {
  DirectMailRateCard,
  LobTier,
  MailCostEstimate,
  MailCostLine,
  MailFormat,
} from "@/types/direct-mail";
import { pieceRate } from "./rate-card";

export const FORMAT_LABELS: Record<MailFormat, string> = {
  postcard_4x6: "4x6 postcard, First Class",
  letter_bw: "One-page letter, black & white, First Class",
};

/** Money math in whole cents, rounded once per line, so totals add up. */
function cents(n: number): number {
  return Math.round(n * 100);
}
function dollars(c: number): number {
  return c / 100;
}

export interface EstimateInput {
  card: DirectMailRateCard;
  tier: LobTier;
  format: MailFormat;
  /** Pieces that will actually be sent (after suppression/skips). */
  quantity: number;
  /** Address verifications this send will consume (one per piece we
   *  verify). Whether Lob bills verification during piece creation is still
   *  unconfirmed by Lob, so the estimate shows it as its own line whenever
   *  the workspace verifies, and the ledger records what actually happened. */
  verifications: number;
  /** Verifications the workspace already used this calendar month. */
  verificationsUsedThisMonth: number;
}

export type EstimateResult =
  | { ok: true; estimate: MailCostEstimate }
  | { ok: false; error: string };

/**
 * Itemized cost estimate for the review step: format × quantity, address
 * verification as its own line, sales tax only when the rate card says Lob
 * applies it, then the total. Pure — the server and the review UI share it.
 */
export function estimateCampaignCost(input: EstimateInput): EstimateResult {
  const { card, tier, format, quantity } = input;
  const rate = pieceRate(card, tier, format);
  if (rate === null) {
    return {
      ok: false,
      error: `The rate card has no ${FORMAT_LABELS[format]} price for the Lob ${tier} tier. Ask your agency owner to update it.`,
    };
  }
  const tierRates = card.tiers[tier]!;
  const lines: MailCostLine[] = [];

  const pieceCents = cents(rate) * quantity;
  lines.push({
    label: FORMAT_LABELS[format],
    quantity,
    unitPrice: rate,
    amount: dollars(pieceCents),
  });

  const remainingIncluded = Math.max(
    0,
    tierRates.avIncludedPerMonth - Math.max(0, input.verificationsUsedThisMonth),
  );
  const billableAv = Math.max(0, input.verifications - remainingIncluded);
  const avCents = cents(tierRates.avOveragePerRequest) * billableAv;
  if (input.verifications > 0) {
    lines.push({
      label: "Address verification",
      quantity: input.verifications,
      unitPrice: tierRates.avOveragePerRequest,
      amount: dollars(avCents),
      note:
        billableAv === 0
          ? `Covered by the ${tierRates.avIncludedPerMonth} included this month.`
          : `${input.verifications - billableAv} included, ${billableAv} billed.`,
    });
  }

  if (card.salesTaxOnPieces) {
    lines.push({
      label: "Sales tax",
      quantity: 1,
      unitPrice: null,
      amount: 0,
      note: "Lob applies sales tax to this mail; the exact amount appears on your Lob invoice.",
    });
  }

  return {
    ok: true,
    estimate: {
      lines,
      total: dollars(pieceCents + avCents),
      rateCardEffectiveDate: card.effectiveDate,
      rateCardSource: card.source,
      tier,
      pieceRate: rate,
      avIncludedPerMonth: tierRates.avIncludedPerMonth,
      avOveragePerRequest: tierRates.avOveragePerRequest,
    },
  };
}

/** Ledger variance: what the ledger recorded minus what the customer confirmed. */
export function computeVariance(ledgerTotal: number, confirmedTotal: number | null): number | null {
  if (confirmedTotal === null) return null;
  return dollars(cents(ledgerTotal) - cents(confirmedTotal));
}

/** True when the client-submitted confirmation matches the server estimate. */
export function totalsMatch(a: number, b: number): boolean {
  return cents(a) === cents(b);
}
