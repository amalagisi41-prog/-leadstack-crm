import "server-only";

/**
 * Google Business Profile extraction via the Google Business Profile API.
 *
 * Agents can authenticate with their Google account to import their Business
 * Profile data directly. This is more reliable than scraping portals because:
 * - The data is structured and verified by Google
 * - No bot-wall issues or rate limiting
 * - Phone, email, hours, service areas all provided
 * - No extraction parsing needed
 *
 * Flow:
 * 1. User clicks "Import from Google Business Profile"
 * 2. They're redirected to Google OAuth consent screen
 * 3. We get an access token + refresh token
 * 4. We call the Google Business Profile API to list their locations
 * 5. We extract profile data for their primary location
 * 6. Extract completes with 100% coverage (all Google-provided fields)
 */

export interface GoogleBusinessProfile {
  agentName: string;
  phone: string;
  email: string;
  website: string;
  brokerage: string;
  serviceAreas: string;
  businessHours: string;
  bio: string;
  headshotUrl?: string;
  /** Business name as registered on the profile (Prompt 72 §4). */
  businessName?: string;
  officeStreet?: string;
  officeCity?: string;
  officeState?: string;
  officeZip?: string;
  /** Google Maps listing for the business (Blueprint: Google Business Profile link). */
  googleBusinessProfileUrl?: string;
  /** Profile categories, joined — mapped to Blueprint specialties. */
  specialties?: string;
  /** The connected Google account's PERSON name and photo. */
  personName?: string;
  personPhotoUrl?: string;
}

/**
 * Google Business Profile API location response (simplified).
 * The actual response is much larger; we extract only what we need.
 */
interface GoogleLocation {
  name: string;
  // Current Business Information API v1 fields.
  title?: string;
  phoneNumbers?: {
    primaryPhone?: string;
    additionalPhones?: string[];
  };
  websiteUri?: string;
  storefrontAddress?: {
    addressLines?: string[];
    locality?: string;
    administrativeArea?: string;
    postalCode?: string;
  };
  profile?: {
    description?: string;
  };
  categories?: {
    primaryCategory?: { displayName?: string };
    additionalCategories?: Array<{ displayName?: string }>;
  };
  serviceArea?: {
    businessType?: string;
    places?: {
      placeInfos?: Array<{
        placeName?: string;
        placeId?: string;
      }>;
    };
  };
  regularHours?: {
    periods?: Array<{
      openDay?: number | string;
      openTime?: { hours?: number; minutes?: number };
      closeDay?: number | string;
      closeTime?: { hours?: number; minutes?: number };
    }>;
  };
  // Legacy response shapes are retained as fallbacks for older API behavior.
  displayName?: string;
  primaryPhone?: string;
  primaryContactInfo?: { emails?: string[] };
  businessType?: string;
  shortDescription?: string;
  serviceAreaBusinesses?: Array<{
    businessType?: string;
    areas?: Array<{ displayName?: string }>;
  }>;
  photos?: Array<{ name?: string; mediaKey?: string; uploadUrl?: string }>;
  metadata?: { mapsUri?: string };
}

/**
 * Build the Google OAuth authorization URL.
 * The user's browser redirects here to consent to data access.
 */
export function buildGoogleOAuthUrl(
  clientId: string,
  redirectUri: string,
  state: string
): string {
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: [
      "https://www.googleapis.com/auth/business.manage",
      "https://www.googleapis.com/auth/userinfo.email",
      "https://www.googleapis.com/auth/userinfo.profile",
    ].join(" "),
    state,
    access_type: "offline", // request refresh token
    prompt: "consent", // force consent screen on each auth (so user sees what we're asking)
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}

/**
 * Exchange the OAuth authorization code for access + refresh tokens.
 */
export async function exchangeGoogleOAuthCode(
  code: string,
  clientId: string,
  clientSecret: string,
  redirectUri: string
): Promise<{
  accessToken: string;
  refreshToken?: string;
  expiresIn: number;
}> {
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
    }),
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(
      `Google OAuth token exchange failed: ${error.error_description || error.error}`
    );
  }

  const data = (await response.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in: number;
  };

  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresIn: data.expires_in,
  };
}


/** Typed failures so every path ends in a specific, plain-language message. */
export type GoogleBusinessErrorCode =
  | "NO_ACCOUNT"
  | "NO_LOCATIONS"
  | "API_ERROR"
  | "TOKEN_EXPIRED";

export class GoogleBusinessError extends Error {
  constructor(
    readonly code: GoogleBusinessErrorCode,
    message: string,
    readonly status?: number
  ) {
    super(message);
    this.name = "GoogleBusinessError";
  }
}

export interface GoogleLocationSummary {
  /** Full resource name, e.g. "accounts/123/locations/456". */
  name: string;
  title: string;
  address: string;
}

const LOCATION_READ_MASK = [
  "title",
  "phoneNumbers",
  "websiteUri",
  "regularHours",
  "profile",
  "serviceArea",
  "storefrontAddress",
  "categories",
  "metadata",
].join(",");

/**
 * List every location the authorized Google account can manage, across all of
 * its accounts. Throws a typed error when there is nothing to import or the
 * API refuses, so the caller can say exactly which.
 */
export async function listGoogleLocations(
  accessToken: string
): Promise<{ locations: GoogleLocationSummary[] }> {
  const accounts = new Set<string>();
  const accountTokens = new Set<string>();
  let accountToken: string | undefined;
  do {
    const url = new URL("https://mybusinessaccountmanagement.googleapis.com/v1/accounts");
    url.searchParams.set("pageSize", "20");
    if (accountToken) url.searchParams.set("pageToken", accountToken);
    const response = await fetch(url.toString(), { headers: { Authorization: `Bearer ${accessToken}` } });
    if (!response.ok) throw await googleApiError(response, "accounts");
    const data = (await response.json()) as { accounts?: Array<{ name: string }>; nextPageToken?: string };
    for (const account of data.accounts ?? []) accounts.add(account.name);
    accountToken = data.nextPageToken || undefined;
    if (accountToken) {
      if (accountTokens.has(accountToken)) throw new GoogleBusinessError("API_ERROR", "Google repeated an account pagination token. Try again.");
      accountTokens.add(accountToken);
    }
  } while (accountToken);
  if (accounts.size === 0) {
    throw new GoogleBusinessError("NO_ACCOUNT", "No Google Business Profile account found.");
  }

  const unique = new Map<string, GoogleLocationSummary>();
  let missingLocationsResource: GoogleBusinessError | null = null;
  for (const account of accounts) {
    const tokens = new Set<string>();
    let pageToken: string | undefined;
    do {
      const url = new URL(`https://mybusinessbusinessinformation.googleapis.com/v1/${account}/locations`);
      url.searchParams.set("readMask", "name,title,storefrontAddress");
      url.searchParams.set("pageSize", "100");
      if (pageToken) url.searchParams.set("pageToken", pageToken);
      const response = await fetch(url.toString(), { headers: { Authorization: `Bearer ${accessToken}` } });
      if (!response.ok) {
        // Preserve the existing exception for an unavailable account's initial list.
        if (response.status === 404 && !pageToken) {
          missingLocationsResource = await googleApiError(response, "locations");
          break;
        }
        throw await googleApiError(response, "locations");
      }
      const data = (await response.json()) as { locations?: GoogleLocation[]; nextPageToken?: string };
      for (const location of data.locations ?? []) {
        const name = normalizeGoogleLocationName(location.name);
        if (!unique.has(name)) {
          unique.set(name, {
            name,
            title: location.title || location.displayName || "Untitled business",
            address: formatAddress(location.storefrontAddress),
          });
        }
      }
      pageToken = data.nextPageToken || undefined;
      if (pageToken) {
        if (tokens.has(pageToken)) throw new GoogleBusinessError("API_ERROR", "Google repeated a location pagination token. Try again.");
        tokens.add(pageToken);
      }
    } while (pageToken);
  }
  const locations = Array.from(unique.values());
  if (locations.length === 0) {
    if (missingLocationsResource) throw missingLocationsResource;
    throw new GoogleBusinessError("NO_LOCATIONS", "No locations on this Google account.");
  }
  return { locations };
}

/** Fetch one chosen location and map it to Blueprint fields. */
export async function fetchGoogleLocationProfile(
  accessToken: string,
  locationName: string
): Promise<GoogleBusinessProfile> {
  const response = await fetch(
    `https://mybusinessbusinessinformation.googleapis.com/v1/${normalizeGoogleLocationName(locationName)}` +
      `?readMask=${encodeURIComponent(LOCATION_READ_MASK)}`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!response.ok) {
    throw await googleApiError(response, "locations");
  }
  const location = (await response.json()) as GoogleLocation;
  return extractGoogleProfile(location);
}

/** Business Information v1 reads locations by their canonical resource name. */
export function normalizeGoogleLocationName(name: string): string {
  const match = name.match(/(?:^|\/)locations\/([^/]+)$/);
  return match ? `locations/${match[1]}` : name;
}

/** Trade a stored refresh token for a fresh access token. */
export async function refreshGoogleAccessToken(
  refreshToken: string,
  clientId: string,
  clientSecret: string
): Promise<string> {
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: refreshToken,
      client_id: clientId,
      client_secret: clientSecret,
    }),
  });
  if (!response.ok) {
    throw new GoogleBusinessError(
      "TOKEN_EXPIRED",
      "Google no longer accepts this connection. Reconnect with Google to continue."
    );
  }
  const data = (await response.json()) as { access_token: string };
  return data.access_token;
}

function formatAddress(address?: GoogleLocation["storefrontAddress"]): string {
  if (!address) return "";
  return [
    ...(address.addressLines ?? []),
    address.locality,
    address.administrativeArea,
    address.postalCode,
  ]
    .filter(Boolean)
    .join(", ");
}

async function googleApiError(
  response: Response,
  step: "accounts" | "locations"
): Promise<GoogleBusinessError> {
  let reason = response.statusText || `HTTP ${response.status}`;
  try {
    const body = (await response.json()) as {
      error?: { message?: string; status?: string };
    };
    if (body.error?.message) {
      reason = body.error.status
        ? `${body.error.message} (${body.error.status})`
        : body.error.message;
    }
  } catch {
    // Non-JSON body: keep the status line.
  }
  const quota = response.status === 429 || /quota/i.test(reason);
  const approval = response.status === 403 && !quota;
  const hint = quota
    ? " Google has rate-limited this connection. Wait a few minutes and try again."
    : approval
      ? " The Google Cloud project behind this deployment may not be approved for the Business Profile APIs yet (a separate, manual Google review: https://developers.google.com/my-business/content/prereqs)."
      : response.status === 404 && step === "locations"
        ? " The project may be approved but the My Business Business Information API still needs to be enabled in Google Cloud Console; confirm it is enabled for project 475530403142, then retry."
      : " Try again in a few minutes.";
  return new GoogleBusinessError(
    "API_ERROR",
    `Google did not return your ${step} (${reason}).${hint}`,
    response.status
  );
}

/**
 * Extract AgentStack profile fields from a Google Business Profile location.
 */
function extractGoogleProfile(location: GoogleLocation): GoogleBusinessProfile {
  const serviceAreas: string[] = [];
  for (const place of location.serviceArea?.places?.placeInfos ?? []) {
    if (place.placeName) serviceAreas.push(place.placeName);
  }
  for (const sab of location.serviceAreaBusinesses ?? []) {
    for (const area of sab.areas ?? []) {
      if (area.displayName) serviceAreas.push(area.displayName);
    }
  }

  const hours = formatBusinessHours(location.regularHours);

  return {
    // Not the business name: agentName is the agent's own name, which Google
    // does not provide. The Google account holder goes to representativeName.
    agentName: "",
    phone:
      location.phoneNumbers?.primaryPhone ||
      location.primaryPhone ||
      "",
    // Business Information API v1 does not expose a business contact email on
    // the Location resource. Keep this blank rather than mislabeling the
    // authenticated Google account email as the business email.
    email: location.primaryContactInfo?.emails?.[0] || "",
    website: location.websiteUri || "",
    brokerage: "",
    serviceAreas: Array.from(new Set(serviceAreas)).join(", "),
    businessHours: hours,
    bio: location.profile?.description || location.shortDescription || "",
    headshotUrl: location.photos?.[0]?.mediaKey || undefined,
    businessName: location.title || location.displayName || "",
    officeStreet: (location.storefrontAddress?.addressLines ?? []).join(", "),
    officeCity: location.storefrontAddress?.locality ?? "",
    officeState: location.storefrontAddress?.administrativeArea ?? "",
    officeZip: location.storefrontAddress?.postalCode ?? "",
    googleBusinessProfileUrl: location.metadata?.mapsUri || "",
    specialties: [location.categories?.primaryCategory?.displayName, ...(location.categories?.additionalCategories ?? []).map((c) => c.displayName)]
      .filter(Boolean)
      .join(", "),
  };
}

/**
 * Format Google's structured hours into human-readable string.
 * Example: "Mon–Fri 9am–6pm, Sat 10am–4pm, Sun Closed"
 */
function formatBusinessHours(
  regularHours?: {
    periods?: Array<{
      openDay?: number | string;
      openTime?: { hours?: number; minutes?: number };
      closeDay?: number | string;
      closeTime?: { hours?: number; minutes?: number };
    }>;
  }
): string {
  if (!regularHours?.periods?.length) return "";

  const dayNames = [
    "Sun",
    "Mon",
    "Tue",
    "Wed",
    "Thu",
    "Fri",
    "Sat",
  ];
  const dayMap: Record<string, number> = {
    SUNDAY: 0,
    MONDAY: 1,
    TUESDAY: 2,
    WEDNESDAY: 3,
    THURSDAY: 4,
    FRIDAY: 5,
    SATURDAY: 6,
  };
  const dayIndex = (value: number | string | undefined): number | null => {
    if (typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 6) {
      return value;
    }
    if (typeof value === "string") {
      const normalized = value.trim().toUpperCase();
      if (normalized in dayMap) return dayMap[normalized];
      const numeric = Number(normalized);
      if (Number.isInteger(numeric) && numeric >= 0 && numeric <= 6) return numeric;
    }
    return null;
  };

  const formatTime = (h: number | undefined, m: number | undefined): string => {
    const hour = Number.isFinite(h) ? Number(h) : 0;
    const minute = Number.isFinite(m) ? Number(m) : 0;
    const period = hour >= 12 ? "pm" : "am";
    const hour12 = hour === 0 ? 12 : hour > 12 ? hour - 12 : hour;
    return minute === 0
      ? `${hour12}${period}`
      : `${hour12}:${minute.toString().padStart(2, "0")}${period}`;
  };

  const grouped: string[] = [];
  for (const period of regularHours.periods) {
    const openDayIndex = dayIndex(period.openDay);
    const closeDayIndex = dayIndex(period.closeDay);
    if (openDayIndex === null || closeDayIndex === null) continue;
    const openDay = dayNames[openDayIndex];
    const closeDay = dayNames[closeDayIndex];
    const openTime = formatTime(period.openTime?.hours, period.openTime?.minutes);
    const closeTime = formatTime(period.closeTime?.hours, period.closeTime?.minutes);

    if (openDayIndex === closeDayIndex) {
      grouped.push(`${openDay} ${openTime}–${closeTime}`);
    } else {
      grouped.push(`${openDay}–${closeDay} ${openTime}–${closeTime}`);
    }
  }

  return grouped.join(", ");
}

/**
 * Verify the OAuth state parameter to prevent CSRF attacks.
 * The state token should be a random string stored in the session.
 */
/**
 * REMOVED — this was not a CSRF check.
 *
 * The previous implementation took `(sentState, expectedState)` and returned
 * `sentState === expectedState && sentState.length > 0`. Its only caller passed
 * the SAME string for both arguments, so it reduced to "is this non-empty" and
 * returned true for any attacker-supplied value. Its own comment admitted it
 * ("For now, we'll verify it's a non-empty string").
 *
 * Use `verifyGoogleOAuthState` from `@/lib/comms/google-oauth-state` instead —
 * that one HMAC-signs the state with AUTOMATIONS_TOKEN_SECRET and compares with
 * timingSafeEqual, matching the Meta flow. Note the two functions shared a name,
 * which is how a real verifier and a no-op ended up coexisting.
 */


/** The connected Google account's own name and photo (a person, not the business). */
export async function fetchGoogleUserInfo(
  accessToken: string
): Promise<{ name: string; picture: string; email: string }> {
  try {
    const res = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", { headers: { Authorization: `Bearer ${accessToken}` } });
    if (!res.ok) return { name: "", picture: "", email: "" };
    const d = (await res.json()) as { name?: string; picture?: string; email?: string };
    return { name: (d.name ?? "").trim(), picture: (d.picture ?? "").trim(), email: (d.email ?? "").trim() };
  } catch {
    return { name: "", picture: "", email: "" };
  }
}
