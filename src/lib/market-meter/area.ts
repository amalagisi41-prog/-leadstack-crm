/**
 * Market Meter geography picker (Prompt 67 Part C): ZIP, county, state or
 * national. County membership comes from the US Census 2020 ZCTA-to-county
 * relationship file (public domain), compacted into zip-county.json — each
 * ZIP is assigned to the county holding most of its land area.
 */
import data from "./zip-county.json";

export type AreaLevel = "zip" | "county" | "state" | "national";

export interface MarketArea {
  level: AreaLevel;
  /** zip: "06902"; county: 5-digit FIPS "09001"; state: "CT"; national: "US". */
  code: string;
}

const STATE_FIPS: Record<string, string> = {
  "01": "AL", "02": "AK", "04": "AZ", "05": "AR", "06": "CA", "08": "CO", "09": "CT", "10": "DE", "11": "DC", "12": "FL",
  "13": "GA", "15": "HI", "16": "ID", "17": "IL", "18": "IN", "19": "IA", "20": "KS", "21": "KY", "22": "LA", "23": "ME",
  "24": "MD", "25": "MA", "26": "MI", "27": "MN", "28": "MS", "29": "MO", "30": "MT", "31": "NE", "32": "NV", "33": "NH",
  "34": "NJ", "35": "NM", "36": "NY", "37": "NC", "38": "ND", "39": "OH", "40": "OK", "41": "OR", "42": "PA", "44": "RI",
  "45": "SC", "46": "SD", "47": "TN", "48": "TX", "49": "UT", "50": "VT", "51": "VA", "53": "WA", "54": "WV", "55": "WI",
  "56": "WY", "72": "PR",
};

const STATE_NAMES: Record<string, string> = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut", DE: "Delaware",
  DC: "District of Columbia", FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa",
  KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota",
  MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey",
  NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon",
  PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah",
  VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming", PR: "Puerto Rico",
};

const COUNTIES = (data as unknown as { counties: Record<string, [string, string]> }).counties;
let zipIndex: Map<string, string> | null = null;
function countyOfZipMap(): Map<string, string> {
  if (!zipIndex) {
    zipIndex = new Map();
    for (const [fips, [, zips]] of Object.entries(COUNTIES)) for (const z of zips.split(" ")) zipIndex.set(z, fips);
  }
  return zipIndex;
}

export function stateOfCounty(fips: string): string | null {
  return STATE_FIPS[fips.slice(0, 2)] ?? null;
}

export function countyOfZip(zip: string): string | null {
  return countyOfZipMap().get(zip) ?? null;
}

export function isKnownArea(a: MarketArea): boolean {
  if (a.level === "national") return a.code === "US";
  if (a.level === "state") return Boolean(STATE_NAMES[a.code]);
  if (a.level === "county") return Boolean(COUNTIES[a.code]);
  return countyOfZipMap().has(a.code);
}

/** "ZIP 06902" / "Fairfield County, CT" / "Connecticut" / "United States". */
export function areaLabel(a: MarketArea): string {
  if (a.level === "national") return "United States";
  if (a.level === "state") return STATE_NAMES[a.code] ?? a.code;
  if (a.level === "county") return `${COUNTIES[a.code]?.[0] ?? a.code}, ${stateOfCounty(a.code) ?? ""}`.replace(/, $/, "");
  return `ZIP ${a.code}`;
}

export function zipsFor(a: MarketArea): string[] {
  if (a.level === "zip") return [a.code];
  if (a.level === "county") return COUNTIES[a.code]?.[1].split(" ") ?? [];
  const all = Object.entries(COUNTIES);
  if (a.level === "state") return all.filter(([f]) => stateOfCounty(f) === a.code).flatMap(([, [, z]]) => z.split(" "));
  return all.flatMap(([, [, z]]) => z.split(" "));
}

/** The next-larger geography for the thin-data fallback (ZIP → county → state). */
export function parentArea(a: MarketArea): MarketArea | null {
  if (a.level === "zip") {
    const c = countyOfZip(a.code);
    return c ? { level: "county", code: c } : null;
  }
  if (a.level === "county") {
    const s = stateOfCounty(a.code);
    return s ? { level: "state", code: s } : null;
  }
  return null;
}

/** Find a county by "Fairfield County, CT" / "Fairfield, CT". */
export function findCounty(name: string, state: string): string | null {
  const want = name.toLowerCase().replace(/\s+county$/, "").trim();
  const st = state.toUpperCase();
  for (const [fips, [n]] of Object.entries(COUNTIES)) {
    if (stateOfCounty(fips) === st && n.toLowerCase().replace(/\s+county$/, "") === want) return fips;
  }
  return null;
}

/** Parse what the owner typed into an area. Returns null when it isn't a real place. */
export function parseArea(level: AreaLevel, input: string): MarketArea | null {
  const t = input.trim();
  if (level === "national") return { level, code: "US" };
  if (level === "zip") return /^\d{5}$/.test(t) && countyOfZipMap().has(t) ? { level, code: t } : null;
  if (level === "state") {
    const up = t.toUpperCase();
    if (STATE_NAMES[up]) return { level, code: up };
    const hit = Object.entries(STATE_NAMES).find(([, n]) => n.toLowerCase() === t.toLowerCase());
    return hit ? { level, code: hit[0] } : null;
  }
  if (/^\d{5}$/.test(t)) return COUNTIES[t] ? { level, code: t } : null;
  const m = /^(.+?),\s*([A-Za-z]{2})$/.exec(t);
  if (!m) return null;
  const fips = findCounty(m[1], m[2]);
  return fips ? { level, code: fips } : null;
}

/** Default: the county of the service area's first town (CT table), else the state. */
export function defaultArea(town: { name: string; state: string; level: string } | null, county: string | null): MarketArea | null {
  if (!town) return null;
  if (town.level === "county") {
    const f = findCounty(town.name, town.state);
    if (f) return { level: "county", code: f };
  }
  if (county) {
    const f = findCounty(county, town.state);
    if (f) return { level: "county", code: f };
  }
  return STATE_NAMES[town.state.toUpperCase()] ? { level: "state", code: town.state.toUpperCase() } : null;
}
