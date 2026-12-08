import "server-only";

import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import { requireSubAccountAdmin } from "@/lib/auth/require-tenancy";
import {
  buildGoogleOAuthUrl,
  exchangeGoogleOAuthCode,
  fetchGoogleBusinessProfile,
  fetchGoogleUserInfo,
} from "@/lib/business-profile/google-business";
import {
  signGoogleOAuthState,
  verifyGoogleOAuthState,
} from "@/lib/comms/google-oauth-state";
import { googleBusinessRedirectUri } from "@/lib/business-profile/google-redirect";
import { businessProfileCompleteness } from "@/lib/business-profile/compile";
import { EMPTY_BUSINESS_PROFILE } from "@/types/business-profile";

/**
 * Google OAuth Client ID and Secret.
 * Get these from Google Cloud Console > Credentials > OAuth 2.0 Client IDs
 */
const GOOGLE_CLIENT_ID = process.env.GOOGLE_OAUTH_CLIENT_ID?.trim();
const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_OAUTH_CLIENT_SECRET?.trim();

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  // Check the user has permission to manage this sub-account
  const auth = await requireSubAccountAdmin(request, id);
  if (auth instanceof NextResponse) return auth;

  // Handle the OAuth callback
  const searchParams = request.nextUrl.searchParams;
  const code = searchParams.get("code");
  const state = searchParams.get("state");
  const error = searchParams.get("error");

  // User denied permission or error occurred
  if (error) {
    return NextResponse.json(
      {
        error: `Google authorization failed: ${error}`,
        code: "GOOGLE_AUTH_DENIED",
      },
      { status: 400 }
    );
  }

  if (!code || !state) {
    return NextResponse.json(
      { error: "Missing OAuth code or state parameter" },
      { status: 400 }
    );
  }

  // Verify the HMAC-signed state, and confirm it names THIS sub-account.
  //
  // The previous check was `verifyGoogleOAuthState(state, state)` — the same
  // string passed as both arguments, which reduced to "is it non-empty" and
  // accepted anything. Combined with an unauthenticated callback that trusted
  // the sub-account id parsed out of that state, an attacker could have had
  // their own Google Business Profile imported into someone else's workspace.
  const verified = verifyGoogleOAuthState(state);
  if (!verified || verified.subAccountId !== id) {
    return NextResponse.json(
      { error: "Invalid state parameter — CSRF check failed" },
      { status: 400 }
    );
  }

  // Validate Google OAuth is configured
  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) {
    return NextResponse.json(
      {
        error:
          "Google OAuth is not configured on this deployment. Ask your administrator to set GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET.",
        code: "GOOGLE_OAUTH_UNCONFIGURED",
      },
      { status: 503 }
    );
  }

  try {
    // Must be the SAME redirect_uri the authorization URL was built with, or
    // Google rejects the exchange with redirect_uri_mismatch. Shared constant
    // so the two can no longer drift apart.
    const redirectUri = googleBusinessRedirectUri();

    const tokens = await exchangeGoogleOAuthCode(
      code,
      GOOGLE_CLIENT_ID,
      GOOGLE_CLIENT_SECRET,
      redirectUri
    );

    // Fetch the user's Google Business Profile
    const [profile, person] = await Promise.all([
      fetchGoogleBusinessProfile(tokens.accessToken),
      fetchGoogleUserInfo(tokens.accessToken),
    ]);

    if (!profile) {
      return NextResponse.json(
        {
          error:
            "No Google Business Profile found for this account. Create a profile at https://www.google.com/business/ and try again.",
          code: "NO_GOOGLE_PROFILE",
        },
        { status: 404 }
      );
    }

    // Calculate completeness
    const completeness = businessProfileCompleteness({
      ...EMPTY_BUSINESS_PROFILE,
      agentName: profile.agentName,
      phone: profile.phone,
      email: profile.email,
      website: profile.website,
      brokerage: profile.brokerage,
      serviceAreas: profile.serviceAreas,
      businessHours: profile.businessHours,
      bio: profile.bio,
      headshotUrl: profile.headshotUrl || "",
    });

    // Return the extracted profile
    // The client will display this as a preview before the user confirms
    return NextResponse.json({
      success: true,
      profile: {
        agentName: profile.agentName,
        phone: profile.phone,
        email: profile.email,
        website: profile.website,
        serviceAreas: profile.serviceAreas,
        businessHours: profile.businessHours,
        bio: profile.bio,
        // Profile photo, falling back to the Google account holder's photo.
        headshotUrl: profile.headshotUrl || person.picture || "",
        // Business name as registered on the profile → brokerage.
        brokerage: profile.businessName || profile.brokerage,
        officeStreet: profile.officeStreet ?? "",
        officeCity: profile.officeCity ?? "",
        officeState: profile.officeState ?? "",
        officeZip: profile.officeZip ?? "",
        specialties: profile.specialties ?? "",
        // A PERSON for registrations — the Google account holder.
        representativeName: person.name,
      },
      completeness,
      source: "google",
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Unknown error";
    console.error("Google Business Profile import failed:", error);

    return NextResponse.json(
      {
        error: `Failed to fetch Google Business Profile: ${message}. Try again or use another import method.`,
        code: "GOOGLE_PROFILE_FETCH_FAILED",
      },
      { status: 502 }
    );
  }
}

/**
 * POST: Initiate Google OAuth flow.
 * The client calls this to get the Google OAuth URL.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  // Check the user has permission to manage this sub-account
  const auth = await requireSubAccountAdmin(request, id);
  if (auth instanceof NextResponse) return auth;

  if (!GOOGLE_CLIENT_ID) {
    return NextResponse.json(
      {
        error:
          "Google OAuth is not configured on this deployment. Ask your administrator to set GOOGLE_OAUTH_CLIENT_ID.",
        code: "GOOGLE_OAUTH_UNCONFIGURED",
      },
      { status: 503 }
    );
  }

  // HMAC-signed state carrying the sub-account id. Previously this was
  // `${id}:${Math.random()...}` — neither cryptographically random nor signed,
  // so anyone could hand-craft a state naming any sub-account.
  const state = signGoogleOAuthState(id, crypto.randomBytes(16).toString("hex"));

  // Static callback route (no dynamic [id] in the path) so it can actually be
  // registered in the Google Cloud console.
  const redirectUri = googleBusinessRedirectUri();

  const authUrl = buildGoogleOAuthUrl(GOOGLE_CLIENT_ID, redirectUri, state);

  return NextResponse.json({ authUrl, state });
}
