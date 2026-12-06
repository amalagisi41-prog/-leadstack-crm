/**
 * Geography for the Market Meter. A reading is stored per geography
 * ("town" or "county") and month. The widget shows the most local
 * geography with enough data: the town when it clears the sample floor,
 * otherwise its county, labelled as the county reading.
 */

export type GeoLevel = "town" | "county";

export interface MeterGeography {
  level: GeoLevel;
  name: string;
  state: string;
}

// Explicit table (kept literal so it's easy to audit and extend).
const CT_COUNTY_OF: Record<string, string> = Object.fromEntries([
  ...["Bethel", "Bridgeport", "Brookfield", "Danbury", "Darien", "Easton", "Fairfield", "Greenwich", "Monroe", "New Canaan", "New Fairfield", "Newtown", "Norwalk", "Redding", "Ridgefield", "Shelton", "Sherman", "Stamford", "Stratford", "Trumbull", "Weston", "Westport", "Wilton"].map((t) => [t.toLowerCase(), "Fairfield County"]),
  ...["Ansonia", "Beacon Falls", "Bethany", "Branford", "Cheshire", "Derby", "East Haven", "Guilford", "Hamden", "Madison", "Meriden", "Middlebury", "Milford", "Naugatuck", "New Haven", "North Branford", "North Haven", "Orange", "Oxford", "Prospect", "Seymour", "Southbury", "Wallingford", "Waterbury", "West Haven", "Wolcott", "Woodbridge"].map((t) => [t.toLowerCase(), "New Haven County"]),
]);

export function countyFor(town: string, state: string): string | null {
  if (state.toUpperCase() !== "CT") return null;
  return CT_COUNTY_OF[town.trim().toLowerCase()] ?? null;
}

export function geoKey(g: MeterGeography): string {
  return `${g.state.toUpperCase()}-${g.level}-${g.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
}

/** First town in a service-area string like "Stamford, Darien, CT" → Stamford, CT. */
export function primaryTownFromServiceArea(serviceAreas: string): MeterGeography | null {
  const text = (serviceAreas || "").trim();
  if (!text) return null;
  const state = /\b(CT|Connecticut)\b/i.test(text) ? "CT" : (/\b([A-Z]{2})\b/.exec(text)?.[1] ?? "CT");
  const first = text.split(/[,;/\n]| and /i).map((s) => s.trim()).find((s) => s && !/^(CT|Connecticut)$/i.test(s));
  if (!first) return null;
  const name = first.replace(/\b(CT|Connecticut)\b/gi, "").replace(/\s+/g, " ").trim();
  if (!name) return null;
  if (/county$/i.test(name)) return { level: "county", name: name.replace(/\b\w/g, (c) => c.toUpperCase()), state };
  return { level: "town", name: name.replace(/\b\w/g, (c) => c.toUpperCase()), state };
}
