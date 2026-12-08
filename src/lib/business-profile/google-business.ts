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

/**
 * Turn a failed Business Profile API response into a message that actually
 * explains what happened, instead of the bare HTTP reason phrase.
 *
 * `response.statusText` for a 403 is just the string "Forbidden" — no matter
 * what Google's real reason was. That was the entire error message shown to
 * operators, which sent them looking for a scope or credentials bug when the
 * real (and far more common) cause is that this Google Cloud project was
 * never approved for the Business Profile APIs: unlike Gmail or most Google
 * APIs, "My Business Account Management" and "My Business Business
 * Information" gate real traffic behind a manual access-request review
 * (https://developers.google.com/my-business/content/prereqs) that is
 * separate from enabling the API in Cloud Console and separate from the
 * OAuth consent screen. A project that hasn't been through that review
 * returns exactly this: a valid token, correct `business.manage` scope,
 * consent successfully granted — and a 403 on every call.
 */
async function describeGoogleBusinessApiError(
  response: Response,
  step: "accounts" | "locations"
): Promise<string> {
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
    // Body wasn't JSON (or was empty) — fall back to the status line above.
  }

  const base = `Failed to fetch Google ${step}: ${reason}`;
  if (response.status === 403) {
    return (
      `${base}. This usually means the Google Cloud project behind this ` +
      `deployment's OAuth client hasn't been approved for the Business ` +
      `Profile APIs yet — that approval is a separate, manual step from ` +
      `enabling the API or granting OAuth consent. Submit the access ` +
      `request at https://developers.google.com/my-business/content/prereqs ` +
      `and try again once Google approves it.`
    );
  }
  return base;
}

/**
 * List the user's Google Business Profiles.
 * Returns their primary (first) location's profile data.
 */
export async function fetchGoogleBusinessProfile(
  accessToken: string
): Promise<GoogleBusinessProfile | null> {
  // Step 1: Get the accounts (usually just one)
  const accountsResponse = await fetch(
    "https://mybusinessaccountmanagement.googleapis.com/v1/accounts",
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );

  if (!accountsResponse.ok) {
    throw new Error(
      await describeGoogleBusinessApiError(accountsResponse, "accounts")
    );
  }

  const accountsData = (await accountsResponse.json()) as {
    accounts?: Array<{ name: string }>;
  };

  if (!accountsData.accounts || accountsData.accounts.length === 0) {
    return null; // No Google Business Profiles
  }

  const accountName = accountsData.accounts[0].name;

  // Step 2: Get locations under the account
  const readMask = [
    "title",
    "phoneNumbers",
    "websiteUri",
    "regularHours",
    "profile",
    "serviceArea",
    "storefrontAddress",
    "categories",
  ].join(",");
  const locationsUrl =
    `https://mybusinessbusinessinformation.googleapis.com/v1/${accountName}/locations?readMask=${encodeURIComponent(readMask)}`;
  const locationsResponse = await fetch(locationsUrl, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!locationsResponse.ok) {
    throw new Error(
      await describeGoogleBusinessApiError(locationsResponse, "locations")
    );
  }

  const locationsData = (await locationsResponse.json()) as {
    locations?: GoogleLocation[];
  };

  if (!locationsData.locations || locationsData.locations.length === 0) {
    return null; // No locations
  }

  // Use the first (primary) location
  const location = locationsData.locations[0];

  // Extract profile data
  return extractGoogleProfile(location);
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
    agentName: location.title || location.displayName || "",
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
export async function fetchGoogleUserInfo(accessToken: string): Promise<{ name: string; picture: string }> {
  try {
    const res = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", { headers: { Authorization: `Bearer ${accessToken}` } });
    if (!res.ok) return { name: "", picture: "" };
    const d = (await res.json()) as { name?: string; picture?: string };
    return { name: (d.name ?? "").trim(), picture: (d.picture ?? "").trim() };
  } catch {
    return { name: "", picture: "" };
  }
}
