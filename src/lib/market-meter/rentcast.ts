import "server-only";

/**
 * RentCast market statistics (https://api.rentcast.io/v1/markets).
 * Licence basis: RentCast's terms grant display, resale and distribution of
 * its data in commercial / paid applications, no attribution required.
 * Statistics are ZIP-level and computed from ACTIVE listings: median days on
 * market, total and new listings. No closed sales, no sold prices.
 */

export interface RentcastZipStats {
  zip: string;
  medianDaysOnMarket: number | null;
  totalListings: number;
  newListings: number;
  /** RentCast's lastUpdatedDate for the sale statistics. */
  lastUpdated: string | null;
}

export class RentcastError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export function rentcastConfigured(): boolean {
  return Boolean(process.env.RENTCAST_API_KEY);
}

export type RentcastLookup =
  | { kind: "data"; stats: RentcastZipStats }
  /** 404, or a 200 whose saleData is empty: RentCast has no figures for the ZIP. */
  | { kind: "none"; status: number }
  /** 200 but not the documented shape — keys recorded as evidence. */
  | { kind: "shape"; status: number; keys: string[] };

/** One ZIP. Throws RentcastError on HTTP errors (status kept for the refresh log). */
export async function lookupRentcastZip(zip: string, fetchImpl: typeof fetch = fetch): Promise<RentcastLookup> {
  const key = process.env.RENTCAST_API_KEY;
  if (!key) throw new RentcastError("RENTCAST_API_KEY is not set", 503);
  const res = await fetchImpl(`https://api.rentcast.io/v1/markets?zipCode=${encodeURIComponent(zip)}&dataType=All&historyRange=1`, {
    headers: { accept: "application/json", "X-Api-Key": key },
    signal: AbortSignal.timeout(15_000),
  });
  if (res.status === 404) return { kind: "none", status: 404 };
  if (!res.ok) {
    const text = (await res.text().catch(() => "")).slice(0, 160).replace(/\s+/g, " ");
    throw new RentcastError(`RentCast returned ${res.status}${text ? `: ${text}` : ""}`, res.status);
  }
  const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  const s = body?.saleData as
    | { medianDaysOnMarket?: number; totalListings?: number; newListings?: number; lastUpdatedDate?: string }
    | null
    | undefined;
  if (!body || typeof body !== "object") return { kind: "shape", status: res.status, keys: [] };
  if (s === null || (s && Object.keys(s).length === 0)) return { kind: "none", status: res.status };
  if (!s || typeof s.totalListings !== "number") {
    return { kind: "shape", status: res.status, keys: [...Object.keys(body), ...(s ? Object.keys(s).map((k) => `saleData.${k}`) : [])].slice(0, 20) };
  }
  return {
    kind: "data",
    stats: {
      zip,
      medianDaysOnMarket: typeof s.medianDaysOnMarket === "number" ? s.medianDaysOnMarket : null,
      totalListings: s.totalListings,
      newListings: typeof s.newListings === "number" ? s.newListings : 0,
      lastUpdated: s.lastUpdatedDate ?? null,
    },
  };
}
