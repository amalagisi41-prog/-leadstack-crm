import "server-only";

import { getAdminDb } from "@/lib/firebase/admin";

/**
 * The per-workspace Google Business Profile connection.
 *
 * - `subAccounts/{id}/secrets/googleBusiness` holds the refresh token. It is
 *   server-only (rules deny every client read), so it never reaches the browser.
 * - `subAccounts/{id}/googleBusiness/connection` is the non-secret marker the
 *   panel shows: which Google account, which location, when.
 *
 * Writing the marker is what turns "Connect with Google" into a connected state,
 * so it is only written after the locations were actually listed.
 */

export interface GoogleConnectionMarker {
  connected: boolean;
  accountEmail: string;
  locationName: string;
  locationTitle: string;
  connectedAt: string;
}

const secretsRef = (subAccountId: string) =>
  getAdminDb().doc(`subAccounts/${subAccountId}/secrets/googleBusiness`);
const markerRef = (subAccountId: string) =>
  getAdminDb().doc(`subAccounts/${subAccountId}/googleBusiness/connection`);

export async function saveGoogleConnection(
  subAccountId: string,
  input: { refreshToken: string; accountEmail: string }
): Promise<void> {
  const now = new Date().toISOString();
  await secretsRef(subAccountId).set({ refreshToken: input.refreshToken, updatedAt: now }, { merge: true });
  await markerRef(subAccountId).set(
    { connected: true, accountEmail: input.accountEmail, connectedAt: now },
    { merge: true }
  );
}

export async function setGoogleLocation(
  subAccountId: string,
  location: { name: string; title: string }
): Promise<void> {
  await markerRef(subAccountId).set(
    { locationName: location.name, locationTitle: location.title },
    { merge: true }
  );
}

export async function loadGoogleConnection(subAccountId: string): Promise<{
  marker: GoogleConnectionMarker | null;
  refreshToken: string | null;
}> {
  const [secret, marker] = await Promise.all([
    secretsRef(subAccountId).get(),
    markerRef(subAccountId).get(),
  ]);
  const data = marker.exists ? (marker.data() as Partial<GoogleConnectionMarker>) : null;
  return {
    marker:
      data && data.connected
        ? {
            connected: true,
            accountEmail: data.accountEmail ?? "",
            locationName: data.locationName ?? "",
            locationTitle: data.locationTitle ?? "",
            connectedAt: data.connectedAt ?? "",
          }
        : null,
    refreshToken: secret.exists ? ((secret.data()?.refreshToken as string) || null) : null,
  };
}

export async function clearGoogleConnection(subAccountId: string): Promise<void> {
  await Promise.all([secretsRef(subAccountId).delete(), markerRef(subAccountId).delete()]);
}
