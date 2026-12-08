import type { BusinessProfileContent } from "@/types/business-profile";
import type { GoogleBusinessProfile, GoogleLocationSummary } from "@/lib/business-profile/google-business";

/**
 * Google → Blueprint field mapping for the Business Profile import.
 * Kept in one place so the report table, the route and the tests agree.
 *
 *   location.title (business name)   → brokerage
 *   account holder name (userinfo)   → representativeName
 *   account holder photo (userinfo)   → headshotUrl (only if the Blueprint has none)
 *   primaryPhone                     → phone
 *   websiteUri                       → website
 *   service-area places              → serviceAreas
 *   regularHours                     → businessHours
 *   profile.description              → bio
 *   primary + additional categories  → specialties
 *   storefront address               → officeStreet / officeCity / officeState / officeZip
 *   metadata.mapsUri                 → googleBusinessProfileUrl
 *
 * Not mapped (see the report): account email (Google gives no business email
 * on the location), agentName (the agent's own name is not in Google),
 * profile and cover photos (media API not in the read mask), ratings and
 * review count (reviews API, not in the read mask).
 */
export function mapGoogleProfileToBlueprint(
  profile: GoogleBusinessProfile,
  person: { name: string; picture: string }
): Partial<BusinessProfileContent> {
  const out: Partial<BusinessProfileContent> = {
    representativeName: person.name,
    brokerage: profile.businessName || "",
    phone: profile.phone,
    website: profile.website,
    serviceAreas: profile.serviceAreas,
    businessHours: profile.businessHours,
    bio: profile.bio,
    officeStreet: profile.officeStreet ?? "",
    officeCity: profile.officeCity ?? "",
    officeState: profile.officeState ?? "",
    officeZip: profile.officeZip ?? "",
    specialties: profile.specialties ?? "",
    googleBusinessProfileUrl: profile.googleBusinessProfileUrl ?? "",
    headshotUrl: person.picture,
  };
  for (const key of Object.keys(out) as (keyof BusinessProfileContent)[]) {
    const value = out[key];
    if (typeof value === "string" && !value.trim()) delete out[key];
  }
  return out;
}

export type LocationChoice =
  | { mode: "single"; location: GoogleLocationSummary }
  | { mode: "pick"; locations: GoogleLocationSummary[] };

/** One location imports directly; several need an explicit pick. Never a silent choice. */
export function chooseLocationMode(locations: GoogleLocationSummary[]): LocationChoice {
  if (locations.length === 1) return { mode: "single", location: locations[0] };
  return { mode: "pick", locations };
}

/**
 * Fields where the fresh Google value differs from a non-blank saved Blueprint
 * value. These are flagged for review and never written on their own.
 */
export function divergentFields(
  saved: Partial<BusinessProfileContent>,
  fresh: Partial<BusinessProfileContent>
): (keyof BusinessProfileContent)[] {
  const keys = Object.keys(fresh) as (keyof BusinessProfileContent)[];
  return keys.filter((key) => {
    const current = String(saved[key] ?? "").trim();
    const next = String(fresh[key] ?? "").trim();
    return current !== "" && next !== "" && current !== next;
  });
}
