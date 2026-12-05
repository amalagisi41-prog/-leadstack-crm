import "server-only";

import { NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase/admin";
import { requireSubAccountAdmin } from "@/lib/auth/require-tenancy";
import {
  buildMetaOAuthUrl,
  metaAppConfigured,
  metaRedirectUri,
  metaScopeList,
  signMetaState,
} from "@/lib/comms/meta";
import type { SubAccountDoc } from "@/types";

/**
 * Starts the Facebook/Instagram connect flow for one workspace:
 *
 *   GET /api/sub-accounts/[id]/meta/connect
 *
 * Admin only. Asks for only the permissions the agency-enabled features use
 * (inbox and/or Social Planner), and sends the admin to Facebook Login with
 * the app's ONE stable redirect URI. The workspace, the admin, and what was
 * requested travel in the signed state. Nothing is marked connected here.
 */
export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const access = await requireSubAccountAdmin(request, id);
  if (access instanceof NextResponse) return access;

  const origin = new URL(request.url).origin;
  const settingsUrl = new URL(`/sa/${id}/dashboard/settings`, process.env.NEXT_PUBLIC_APP_URL || origin);
  settingsUrl.hash = "meta-connection";

  const snap = await getAdminDb().doc(`subAccounts/${id}`).get();
  const sa = snap.exists ? (snap.data() as SubAccountDoc) : null;
  const inbox = sa?.metaInboxEnabledByAgency === true;
  const publish = sa?.socialPlannerEnabledByAgency === true;
  if (!inbox && !publish) {
    settingsUrl.searchParams.set("meta", "gate_off");
    return NextResponse.redirect(settingsUrl);
  }
  if (!metaAppConfigured() || !process.env.AUTOMATIONS_TOKEN_SECRET) {
    settingsUrl.searchParams.set("meta", "not_configured");
    return NextResponse.redirect(settingsUrl);
  }

  const state = signMetaState({ subAccountId: id, uid: access.uid, inbox, publish });
  return NextResponse.redirect(
    buildMetaOAuthUrl({
      redirectUri: metaRedirectUri(origin),
      state,
      scope: metaScopeList({ inbox, publish }),
    }),
  );
}
