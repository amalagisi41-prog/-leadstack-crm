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

/** Returns null when RentCast has no sale statistics for the ZIP (404 / empty). */
export async function fetchRentcastZip(zip: string, fetchImpl: typeof fetch = fetch): Promise<RentcastZipStats | null> {
  const key = process.env.RENTCAST_API_KEY;
  if (!key) throw new RentcastError("RENTCAST_API_KEY is not set", 503);
  const res = await fetchImpl(`https://api.rentcast.io/v1/markets?zipCode=${encodeURIComponent(zip)}&dataType=Sale&historyRange=1`, {
    headers: { accept: "application/json", "X-Api-Key": key },
    signal: AbortSignal.timeout(15_000),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new RentcastError(`RentCast returned ${res.status}`, res.status);
  const body = (await res.json()) as {
    saleData?: { medianDaysOnMarket?: number; totalListings?: number; newListings?: number; lastUpdatedDate?: string } | null;
  };
  const s = body.saleData;
  if (!s || typeof s.totalListings !== "number") return null;
  return {
    zip,
    medianDaysOnMarket: typeof s.medianDaysOnMarket === "number" ? s.medianDaysOnMarket : null,
    totalListings: s.totalListings,
    newListings: typeof s.newListings === "number" ? s.newListings : 0,
    lastUpdated: s.lastUpdatedDate ?? null,
  };
}
