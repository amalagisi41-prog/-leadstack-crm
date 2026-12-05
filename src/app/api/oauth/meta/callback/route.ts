import "server-only";

import { NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase/admin";
import { requireSubAccountAdmin } from "@/lib/auth/require-tenancy";
import {
  exchangeCodeForUserToken,
  exchangeForLongLivedUserToken,
  getGrantedScopes,
  listMetaPages,
  metaAppConfigured,
  metaRedirectUri,
  metaScopeList,
  verifyMetaState,
} from "@/lib/comms/meta";
import { deriveMetaCapabilities, splitRequestedScopes } from "@/lib/comms/meta-capabilities";
import { finalizeMetaConnection } from "@/lib/comms/meta-connect";
import { writeMetaPending } from "@/lib/comms/sub-account-secrets";
import type { SubAccountDoc } from "@/types";

/**
 * The ONE Facebook Login redirect URI for the whole app:
 *
 *   GET /api/oauth/meta/callback?code=…&state=…
 *
 * Which workspace this is for comes only from the signed `state`, which is
 * verified before anything else is read from it. The browser must belong to
 * the same admin who started the flow, and that admin must still be an admin
 * of the workspace. Only after Meta returns a token does the connection flip
 * to connected (or wait for the admin to pick a Page when several came back).
 * Always redirects to the workspace's Settings with a `?meta=…` status, or to
 * the app root when the state can't be trusted (no workspace to name).
 */

function base(request: Request): string {
  return (process.env.NEXT_PUBLIC_APP_URL || new URL(request.url).origin).replace(/\/$/, "");
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const rejected = (reason: string) => {
    const to = new URL("/agency", base(request));
    to.searchParams.set("meta", "bad_state");
    console.warn(`[meta/callback] state rejected: ${reason}`);
    return NextResponse.redirect(to);
  };

  const check = verifyMetaState(url.searchParams.get("state"));
  if (!check.ok) return rejected(check.reason);
  const st = check.state;

  const settingsUrl = new URL(`/sa/${st.subAccountId}/dashboard/settings`, base(request));
  settingsUrl.hash = "meta-connection";
  const finish = (status: string) => {
    settingsUrl.searchParams.set("meta", status);
    return NextResponse.redirect(settingsUrl);
  };

  const access = await requireSubAccountAdmin(request, st.subAccountId);
  if (access instanceof NextResponse) return rejected("caller is not an admin of the workspace");
  if (access.uid !== st.uid) return rejected("signed-in user differs from the one who started the flow");

  const code = url.searchParams.get("code");
  if (url.searchParams.get("error") || !code) return finish("cancelled");
  if (!metaAppConfigured()) return finish("not_configured");

  const snap = await getAdminDb().doc(`subAccounts/${st.subAccountId}`).get();
  const sa = snap.exists ? (snap.data() as SubAccountDoc) : null;
  // Gates as they are NOW, intersected with what was requested.
  const inbox = st.inbox && sa?.metaInboxEnabledByAgency === true;
  const publish = st.publish && sa?.socialPlannerEnabledByAgency === true;
  if (!inbox && !publish) return finish("gate_off");

  try {
    const shortLived = await exchangeCodeForUserToken(code, metaRedirectUri(url.origin));
    // Long-lived user token first: a Page token inherits its user token's life.
    const { accessToken: userToken } = await exchangeForLongLivedUserToken(shortLived);
    const granted = await getGrantedScopes(userToken);
    const requested = metaScopeList({ inbox: st.inbox, publish: st.publish }).split(",");
    const { grantedScopes, declinedScopes } = splitRequestedScopes(requested, granted);
    const capabilities = deriveMetaCapabilities(granted, { inbox, publish });

    const pages = (await listMetaPages(userToken)).filter((p) => p.accessToken);
    if (pages.length === 0) return finish("no_pages");

    if (pages.length > 1) {
      // The admin picks which Page this workspace uses; nothing is connected yet.
      await writeMetaPending(st.subAccountId, {
        uid: st.uid,
        userAccessToken: userToken,
        pages,
        grantedScopes,
        declinedScopes,
        capabilities,
        createdAt: Date.now(),
      });
      return finish("choose_page");
    }

    const { subscribed } = await finalizeMetaConnection({
      subAccountId: st.subAccountId,
      uid: st.uid,
      page: pages[0],
      userAccessToken: userToken,
      capabilities,
      grantedScopes,
      declinedScopes,
    });
    return finish(subscribed ? "connected" : "connected_no_sub");
  } catch (err) {
    console.error(`[meta/callback] connect failed sa=${st.subAccountId}`, err instanceof Error ? err.message : "error");
    return finish("error");
  }
}
