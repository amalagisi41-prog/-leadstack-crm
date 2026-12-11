import "server-only";

import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import { requireSubAccountAdmin } from "@/lib/auth/require-tenancy";
import {
  GoogleBusinessError,
  buildGoogleOAuthUrl,
  exchangeGoogleOAuthCode,
  fetchGoogleLocationProfile,
  fetchGoogleUserInfo,
  listGoogleLocations,
  normalizeGoogleLocationName,
  refreshGoogleAccessToken,
} from "@/lib/business-profile/google-business";
import {
  signGoogleOAuthState,
  verifyGoogleOAuthState,
} from "@/lib/comms/google-oauth-state";
import { googleBusinessRedirectUri } from "@/lib/business-profile/google-redirect";
import { businessProfileCompleteness } from "@/lib/business-profile/compile";
import { EMPTY_BUSINESS_PROFILE } from "@/types/business-profile";
import {
  clearGoogleConnection,
  loadGoogleConnection,
  saveGoogleConnection,
  setGoogleLocation,
} from "@/lib/business-profile/google-connection";
import {
  chooseLocationMode,
  mapGoogleProfileToBlueprint,
} from "@/lib/business-profile/google-import-map";

const GOOGLE_CLIENT_ID = process.env.GOOGLE_OAUTH_CLIENT_ID?.trim();
const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_OAUTH_CLIENT_SECRET?.trim();

/** Every failure is logged server-side with the workspace id, and returns a named code. */
function fail(id: string, status: number, code: string, error: string, detail?: unknown) {
  console.error(`[business-profile/import-google] sub=${id} code=${code}`, detail ?? "");
  return NextResponse.json({ error, code }, { status });
}

function completenessOf(profile: Record<string, unknown>): number {
  return businessProfileCompleteness({
    ...EMPTY_BUSINESS_PROFILE,
    ...(profile as Partial<typeof EMPTY_BUSINESS_PROFILE>),
  });
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const auth = await requireSubAccountAdmin(request, id);
  if (auth instanceof NextResponse) return auth;

  const sp = request.nextUrl.searchParams;
  // A return kept while billing was pending (Prompt: Google return survives the
  // billing gate). Taken once, then handled exactly like a fresh return.
  let code = sp.get("code");
  let state = sp.get("state");
  if (sp.get("pending") === "1") {
    // The callback already exchanged the code and stored the connection. With a
    // connection in place, this is the refresh path; without one, nothing pends.
    const stored = await loadGoogleConnection(id);
    if (!stored.marker || !stored.refreshToken) {
      return NextResponse.json({ success: false, code: "NO_PENDING_RETURN", error: "No pending Google connection." }, { status: 404 });
    }
    sp.set("refresh", "1");
    code = null;
    state = null;
  }
  const oauthError = sp.get("error");
  const locationName = sp.get("location");

  // Connection status for the panel (no secrets leave the server).
  if (sp.get("status") === "1") {
    const { marker } = await loadGoogleConnection(id);
    return NextResponse.json({ connection: marker });
  }

  if (oauthError) {
    return fail(id, 400, "GOOGLE_AUTH_DENIED", `Google authorization was not granted (${oauthError}). Connect again and approve access.`);
  }

  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) {
    return fail(id, 503, "GOOGLE_OAUTH_UNCONFIGURED", "Google sign-in is not configured on this deployment. Ask your administrator to set GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET.");
  }

  // 1) First call after Google redirects back: exchange the one-time code.
  if (code && state) {
    const verified = verifyGoogleOAuthState(state);
    if (!verified || verified.subAccountId !== id) {
      return fail(id, 400, "INVALID_STATE", "This Google connection link is no longer valid. Start the import again from your Business Blueprint.");
    }
    let tokens: Awaited<ReturnType<typeof exchangeGoogleOAuthCode>>;
    try {
      tokens = await exchangeGoogleOAuthCode(code, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, googleBusinessRedirectUri());
    } catch (error) {
      return fail(id, 400, "TOKEN_EXCHANGE_FAILED", "Google would not complete the connection. Reconnect with Google to try again.", error);
    }
    if (!tokens.refreshToken) {
      return fail(id, 400, "TOKEN_EXCHANGE_FAILED", "Google did not issue a lasting connection. Reconnect with Google and approve access again.");
    }
    const person = await fetchGoogleUserInfo(tokens.accessToken);
    const accountEmail = person.email;
    try {
      const { locations } = await listGoogleLocations(tokens.accessToken);
      // Keep the connection once the locations are known.
      await saveGoogleConnection(id, { refreshToken: tokens.refreshToken, accountEmail });
      const choice = chooseLocationMode(locations);
      if (choice.mode === "pick") {
        return NextResponse.json({ success: true, mode: "pick", accountEmail, locations: choice.locations });
      }
      await setGoogleLocation(id, { name: choice.location.name, title: choice.location.title });
      const profile = await fetchGoogleLocationProfile(tokens.accessToken, choice.location.name);
      const mapped = mapGoogleProfileToBlueprint(profile, person);
      return NextResponse.json({
        success: true,
        mode: "single",
        accountEmail,
        location: { name: choice.location.name, title: choice.location.title },
        profile: mapped,
        completeness: completenessOf(mapped),
        source: "google",
      });
    } catch (error) {
      return googleErrorResponse(id, error, accountEmail);
    }
  }

  // 2) Picker choice or refresh: use the stored connection.
  const stored = await loadGoogleConnection(id);
  if (!stored.marker || !stored.refreshToken) {
    return fail(id, 409, "NOT_CONNECTED", "This workspace isn't connected to Google yet. Connect with Google first.");
  }
  try {
    const accessToken = await refreshGoogleAccessToken(stored.refreshToken, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET);
    const target = normalizeGoogleLocationName(locationName ?? stored.marker.locationName);
    if (!target) {
      const { locations } = await listGoogleLocations(accessToken);
      // A single location imports directly; several need the explicit picker.
      if (locations.length !== 1) {
        return NextResponse.json({ success: true, mode: "pick", accountEmail: stored.marker.accountEmail, locations });
      }
      const only = locations[0];
      const person = await fetchGoogleUserInfo(accessToken);
      const profile = await fetchGoogleLocationProfile(accessToken, only.name);
      await setGoogleLocation(id, { name: only.name, title: only.title });
      const mapped = mapGoogleProfileToBlueprint(profile, person);
      return NextResponse.json({
        success: true,
        mode: "single",
        accountEmail: stored.marker.accountEmail,
        location: { name: only.name, title: only.title },
        profile: mapped,
        completeness: completenessOf(mapped),
        source: "google",
      });
    }
    const person = await fetchGoogleUserInfo(accessToken);
    const profile = await fetchGoogleLocationProfile(accessToken, target);
    const title = locationName ? (await listTitle(accessToken, target)) : stored.marker.locationTitle;
    await setGoogleLocation(id, { name: target, title });
    const mapped = mapGoogleProfileToBlueprint(profile, person);
    return NextResponse.json({
      success: true,
      mode: sp.get("refresh") === "1" ? "refresh" : "single",
      accountEmail: stored.marker.accountEmail,
      location: { name: target, title },
      profile: mapped,
      completeness: completenessOf(mapped),
      source: "google",
    });
  } catch (error) {
    return googleErrorResponse(id, error, stored.marker.accountEmail);
  }
}

/** The location title for a chosen location: the listing is the only source for it. */
async function listTitle(accessToken: string, name: string): Promise<string> {
  const { locations } = await listGoogleLocations(accessToken);
  const target = normalizeGoogleLocationName(name);
  return locations.find((l) => normalizeGoogleLocationName(l.name) === target)?.title ?? "";
}

function googleErrorResponse(id: string, error: unknown, accountEmail: string) {
  if (error instanceof GoogleBusinessError) {
    if (error.code === "NO_ACCOUNT") {
      return fail(id, 404, "NO_GOOGLE_ACCOUNT", `The Google account ${accountEmail} has no Google Business Profile. Create one at google.com/business, or connect a different Google account.`, error);
    }
    if (error.code === "NO_LOCATIONS") {
      return fail(id, 404, "NO_GOOGLE_LOCATIONS", `The Google account ${accountEmail} has a Business Profile account but no locations on it. Add your business location in Google, then import again.`, error);
    }
    if (error.code === "TOKEN_EXPIRED") {
      return fail(id, 401, "TOKEN_EXPIRED", error.message, error);
    }
    return fail(id, 502, "GOOGLE_API_ERROR", error.message, error);
  }
  return fail(id, 502, "GOOGLE_API_ERROR", "Couldn't reach Google just now. Try again in a few minutes.", error);
}

/** Disconnect: forget the stored connection for this workspace only. */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const auth = await requireSubAccountAdmin(request, id);
  if (auth instanceof NextResponse) return auth;
  await clearGoogleConnection(id);
  return NextResponse.json({ ok: true });
}

/** POST: start the OAuth consent. Unchanged scopes and redirect. */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const auth = await requireSubAccountAdmin(request, id);
  if (auth instanceof NextResponse) return auth;
  if (!GOOGLE_CLIENT_ID) {
    return NextResponse.json(
      {
        error: "Google sign-in is not configured on this deployment. Ask your administrator to set GOOGLE_OAUTH_CLIENT_ID.",
        code: "GOOGLE_OAUTH_UNCONFIGURED",
      },
      { status: 503 }
    );
  }
  const state = signGoogleOAuthState(id, crypto.randomBytes(16).toString("hex"));
  const authUrl = buildGoogleOAuthUrl(GOOGLE_CLIENT_ID, googleBusinessRedirectUri(), state);
  return NextResponse.json({ authUrl, state });
}
