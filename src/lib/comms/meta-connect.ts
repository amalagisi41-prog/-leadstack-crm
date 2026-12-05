import "server-only";

import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebase/admin";
import { subscribePageToWebhook } from "@/lib/comms/meta";
import { clearMetaPending, writeMetaSecrets } from "@/lib/comms/sub-account-secrets";

export interface ConnectablePage {
  id: string;
  name: string;
  accessToken: string;
  instagramBusinessAccountId: string | null;
  instagramUsername: string | null;
}

/**
 * The single place a workspace's Meta connection becomes "connected". Only
 * reached after the OAuth callback has verified the signed state and Meta has
 * returned a token — never from a button click. Returns whether the Page's
 * webhook subscription (needed for the inbox) succeeded.
 */
export async function finalizeMetaConnection(input: {
  subAccountId: string;
  uid: string;
  page: ConnectablePage;
  userAccessToken: string;
  capabilities: { inbox: boolean; publish: boolean };
  grantedScopes: string[];
  declinedScopes: string[];
}): Promise<{ subscribed: boolean }> {
  const { subAccountId, page } = input;

  // The webhook subscription only matters for the inbox.
  let subscribed = true;
  if (input.capabilities.inbox) {
    try {
      await subscribePageToWebhook(page.id, page.accessToken);
    } catch (err) {
      subscribed = false;
      console.warn(`[meta/connect] page subscribe failed sa=${subAccountId} page=${page.id}`, err instanceof Error ? err.message : "error");
    }
  }

  // Secrets first, so a crash between writes never leaves a connection that
  // looks live with no credential behind it.
  await writeMetaSecrets(subAccountId, {
    pageAccessToken: page.accessToken,
    userAccessToken: input.userAccessToken,
    userTokenObtainedAt: Date.now(),
  });

  // Full-object write: a reconnect also clears a stale `needsReconnect`.
  await getAdminDb()
    .doc(`subAccounts/${subAccountId}`)
    .update({
      metaConfig: {
        connected: true,
        pageId: page.id,
        pageName: page.name,
        instagramBusinessAccountId: page.instagramBusinessAccountId,
        instagramUsername: page.instagramUsername,
        capabilities: input.capabilities,
        grantedScopes: input.grantedScopes,
        declinedScopes: input.declinedScopes,
        connectedByUid: input.uid,
        connectedAt: FieldValue.serverTimestamp(),
      },
      updatedAt: FieldValue.serverTimestamp(),
    });
  await clearMetaPending(subAccountId).catch(() => undefined);
  return { subscribed };
}
