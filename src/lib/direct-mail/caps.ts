import type { TierRates } from "@/types/direct-mail";

/**
 * Lob tier mailing caps are SOFT at Lob: mail over the cap may still go out,
 * but Lob can bill that month at the higher tier's pricing or suspend an
 * account that keeps exceeding it. AgentStack therefore warns at ~80% of the
 * monthly cap and blocks new submissions at the cap, so a workspace never
 * drifts over it unknowingly. Upgrading happens in the workspace's own Lob
 * account, by the workspace — never here.
 */

export const CAP_WARN_RATIO = 0.8;

export interface CapUsage {
  /** Live mailings already sent this calendar month (UTC — Lob resets the
   *  1st at 12:00 AM UTC). */
  sentThisMonth: number;
  sentThisYear: number;
}

export type CapCheck =
  | { level: "ok"; message: null }
  | { level: "warn"; message: string }
  | { level: "block"; message: string };

export function checkCaps(
  rates: Pick<TierRates, "monthlyMailingCap" | "annualMailingCap">,
  usage: CapUsage,
  newPieces: number,
): CapCheck {
  const { monthlyMailingCap: m, annualMailingCap: y } = rates;
  const afterMonth = usage.sentThisMonth + newPieces;
  const afterYear = usage.sentThisYear + newPieces;

  if (m !== null && afterMonth > m) {
    return {
      level: "block",
      message: `This send would take your Lob account to ${afterMonth} of its ${m} monthly mailings. Lob may bill the whole month at a higher tier's pricing, so sending is paused. Reduce the audience, wait until the 1st (UTC), or upgrade in your own Lob account.`,
    };
  }
  if (y !== null && afterYear > y) {
    return {
      level: "block",
      message: `This send would take your Lob account to ${afterYear} of its ${y} annual mailings. Sending is paused until you reduce the audience or upgrade in your own Lob account.`,
    };
  }
  if (m !== null && afterMonth >= Math.ceil(m * CAP_WARN_RATIO)) {
    return {
      level: "warn",
      message: `After this send your Lob account will have used ${afterMonth} of its ${m} monthly mailings.`,
    };
  }
  return { level: "ok", message: null };
}

/**
 * Break-even between two tiers for one format: the monthly volume at which
 * the higher tier's subscription is paid back by its lower per-piece rate.
 * Null when it never pays back. Uses only rate-card values.
 */
export function breakEvenVolume(
  lowerTierRate: number,
  higherTierRate: number,
  higherTierMonthly: number,
): number | null {
  const saving = lowerTierRate - higherTierRate;
  if (saving <= 0) return null;
  return Math.ceil(higherTierMonthly / saving);
}

/** `YYYY-MM` and `YYYY` buckets in UTC, matching Lob's reset. */
export function usageBuckets(now: Date): { month: string; year: string } {
  const y = now.getUTCFullYear();
  const mo = String(now.getUTCMonth() + 1).padStart(2, "0");
  return { month: `${y}-${mo}`, year: String(y) };
}
