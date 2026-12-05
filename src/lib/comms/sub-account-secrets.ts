import "server-only";

import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebase/admin";

/**
 * Server-only secret storage for sub-account integrations.
 *
 * WHY THIS EXISTS
 * ---------------
 * `subAccounts/{id}` is readable by every ACTIVE member of the sub-account —
 * including the lowest `collaborator` role (see firestore.rules, the
 * `isSubMemberActive()` branch). Firestore has no field-level read rules, so
 * any credential stored on that document is readable by anyone who can read
 * the document at all.
 *
 * That is tolerable for a display name. It is not tolerable for an OAuth
 * refresh token: refresh tokens do not expire on their own and grant ongoing
 * send-as access to the operator's real Google Workspace mailbox. A
 * collaborator (or anyone who obtains a collaborator session) could extract
 * one and send mail as the business indefinitely, off-platform and invisible
 * to our logs.
 *
 * Secrets therefore live in `subAccounts/{id}/secrets/{name}`, which has an
 * explicit `allow read, write: if false` rule — no client, at any role, ever
 * reads them. Only the Admin SDK (this module) touches them.
 *
 * The PUBLIC half of each config (status, sender identity, connection
 * metadata) stays on the parent document so the settings UI can render the
 * connected state without a privileged read.
 */

const SECRETS_COLLECTION = "secrets";

export const GOOGLE_WORKSPACE_SECRET = "googleWorkspace";
export const META_SECRET = "meta";
export const IDX_SECRET = "idx";

export interface GoogleWorkspaceSecrets {
  accessToken: string;
  refreshToken: string | null;
  /** Epoch milliseconds. Stored as a number so it survives a Firestore
   *  round-trip without Timestamp/Date ambiguity at the call site. */
  expiresAt: number;
}

function secretRef(subAccountId: string, name: string) {
  return getAdminDb().doc(
    `subAccounts/${subAccountId}/${SECRETS_COLLECTION}/${name}`,
  );
}

/**
 * Normalizes the several shapes `expiresAt` has been persisted as over the
 * life of this field: a Firestore Timestamp, a JS Date, or epoch millis.
 */
export function toEpochMillis(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (value instanceof Date) return value.getTime();
  if (
    value &&
    typeof value === "object" &&
    "toDate" in value &&
    typeof (value as { toDate: unknown }).toDate === "function"
  ) {
    try {
      return (value as { toDate: () => Date }).toDate().getTime();
    } catch {
      return null;
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Google Workspace
// ---------------------------------------------------------------------------

export async function writeGoogleWorkspaceSecrets(
  subAccountId: string,
  secrets: GoogleWorkspaceSecrets,
): Promise<void> {
  // Google only returns a refresh_token on the first consent for a given
  // client/user pair. On a re-consent that omits it, writing `null` here
  // would destroy the working refresh token and silently downgrade the
  // connection to "expires in an hour, then dead". Omit the field instead so
  // the merge leaves the stored one intact.
  const payload: Record<string, unknown> = {
    accessToken: secrets.accessToken,
    expiresAt: secrets.expiresAt,
    updatedAt: FieldValue.serverTimestamp(),
  };
  if (secrets.refreshToken) {
    payload.refreshToken = secrets.refreshToken;
  }

  await secretRef(subAccountId, GOOGLE_WORKSPACE_SECRET).set(payload, {
    merge: true,
  });
}

/**
 * Reads the Google Workspace tokens for a sub-account.
 *
 * Lazily migrates connections made before this module existed: those wrote
 * `accessToken` / `refreshToken` / `expiresAt` inline on the parent
 * `subAccounts/{id}` document, where members could read them. The first read
 * after this ships copies them into the secrets subcollection and DELETES the
 * inline copies, so the exposure window closes on its own without a manual
 * backfill. Same lazy one-time-split shape as
 * `lib/comms/ai/agent.ts::maybeMigrateLegacy()`.
 *
 * Returns null when the sub-account has no stored tokens at all.
 */
export async function loadGoogleWorkspaceSecrets(
  subAccountId: string,
): Promise<GoogleWorkspaceSecrets | null> {
  const ref = secretRef(subAccountId, GOOGLE_WORKSPACE_SECRET);
  const snap = await ref.get();

  if (snap.exists) {
    const data = snap.data() as Partial<GoogleWorkspaceSecrets> | undefined;
    if (data?.accessToken) {
      return {
        accessToken: data.accessToken,
        refreshToken: data.refreshToken ?? null,
        expiresAt: toEpochMillis(data.expiresAt) ?? 0,
      };
    }
  }

  return migrateLegacyGoogleWorkspaceSecrets(subAccountId);
}

async function migrateLegacyGoogleWorkspaceSecrets(
  subAccountId: string,
): Promise<GoogleWorkspaceSecrets | null> {
  const db = getAdminDb();
  const parentRef = db.doc(`subAccounts/${subAccountId}`);
  const parentSnap = await parentRef.get();
  if (!parentSnap.exists) return null;

  const legacy = parentSnap.data()?.googleWorkspaceConfig as
    | {
        accessToken?: string;
        refreshToken?: string | null;
        expiresAt?: unknown;
      }
    | undefined;

  if (!legacy?.accessToken) return null;

  const secrets: GoogleWorkspaceSecrets = {
    accessToken: legacy.accessToken,
    refreshToken: legacy.refreshToken ?? null,
    expiresAt: toEpochMillis(legacy.expiresAt) ?? 0,
  };

  await writeGoogleWorkspaceSecrets(subAccountId, secrets);

  // Strip the inline copies. This is the whole point of the migration — the
  // secrets are useless in the subcollection if they also stay readable on
  // the parent doc.
  await parentRef.update({
    "googleWorkspaceConfig.accessToken": FieldValue.delete(),
    "googleWorkspaceConfig.refreshToken": FieldValue.delete(),
    "googleWorkspaceConfig.expiresAt": FieldValue.delete(),
  });

  console.info(
    `[sub-account-secrets] migrated inline Google Workspace tokens to secrets subcollection for sa=${subAccountId}`,
  );

  return secrets;
}

export async function deleteGoogleWorkspaceSecrets(
  subAccountId: string,
): Promise<void> {
  await secretRef(subAccountId, GOOGLE_WORKSPACE_SECRET).delete();
}

// ---------------------------------------------------------------------------
// Shared migration helper
// ---------------------------------------------------------------------------

/**
 * Moves inline credential fields off `subAccounts/{id}` into the secrets
 * subcollection, one integration at a time.
 *
 * Every integration below follows the identical shape, so the sequencing lives
 * here rather than being retyped (and subtly varied) three times:
 *
 *   1. Read the secrets doc. If it already holds the credential, done.
 *   2. Otherwise read the parent's config object and look for the inline copy.
 *   3. Copy it into the secrets doc FIRST, then delete the inline fields.
 *
 * Order matters in step 3. Deleting before writing would, on a crash between
 * the two, destroy a credential the operator would then have to re-obtain from
 * a third party. Writing first is idempotent: a crash after the write leaves a
 * readable duplicate that the next call cleans up.
 *
 * `publicPatch` is applied in the same update as the deletes. It exists because
 * some UI derived "is this connected?" from the presence of the secret itself —
 * deleting the secret without leaving a public marker behind would show a
 * working integration as disconnected.
 */
async function migrateInlineSecret<T extends object>(opts: {
  subAccountId: string;
  secretName: string;
  /** The field on `subAccounts/{id}` holding the config object. */
  parentField: string;
  /** Reads the secret out of the legacy inline config; null when absent. */
  extract: (legacy: Record<string, unknown>) => T | null;
  /** Inline field paths to delete, relative to `parentField`. */
  inlineFields: string[];
  /** Non-secret fields to set on the parent in the same write. */
  publicPatch?: Record<string, unknown>;
}): Promise<T | null> {
  const db = getAdminDb();
  const parentRef = db.doc(`subAccounts/${opts.subAccountId}`);
  const parentSnap = await parentRef.get();
  if (!parentSnap.exists) return null;

  const legacy = parentSnap.data()?.[opts.parentField] as
    | Record<string, unknown>
    | undefined;
  if (!legacy) return null;

  const secrets = opts.extract(legacy);
  if (!secrets) return null;

  await secretRef(opts.subAccountId, opts.secretName).set(
    { ...secrets, updatedAt: FieldValue.serverTimestamp() },
    { merge: true },
  );

  const update: Record<string, unknown> = { ...(opts.publicPatch ?? {}) };
  for (const field of opts.inlineFields) {
    update[`${opts.parentField}.${field}`] = FieldValue.delete();
  }
  await parentRef.update(update);

  console.info(
    `[sub-account-secrets] migrated inline ${opts.secretName} credentials to secrets subcollection for sa=${opts.subAccountId}`,
  );

  return secrets;
}

// ---------------------------------------------------------------------------
// Meta (Facebook Page + Instagram) — one Page access token
// ---------------------------------------------------------------------------

export interface MetaSecrets {
  /**
   * Long-lived Page access token. Sends and receives on Messenger + IG DM,
   * publishes Social Planner posts, and (un)subscribes the Page to our webhook.
   *
   * Long-lived means roughly 60 days with no user interaction, and Meta renews
   * it on use — so a leaked one is a durable ability to post as the business
   * and read its DMs, not a brief window.
   */
  pageAccessToken: string;
  /**
   * Long-lived USER access token the Page token above was derived from. Kept
   * so the weekly refresh job (`lib/comms/meta-refresh.ts`) can re-exchange it
   * for a fresh one and re-derive a fresh Page token before either expires —
   * without this, the connection would silently die ~60 days after connecting
   * and the operator would have to notice and manually reconnect. Optional so
   * connections made before this existed (which only ever stored the Page
   * token) still read cleanly; those just can't auto-refresh until the
   * operator reconnects once.
   */
  userAccessToken?: string;
  /** Epoch millis the stored `userAccessToken` was last obtained/refreshed. */
  userTokenObtainedAt?: number;
}

/**
 * A connect that found more than one Page waits here (server-only) while the
 * admin chooses which Page this workspace uses. Expires after 15 minutes;
 * nothing is connected until the choice is made.
 */
export const META_PENDING_SECRET = "metaPending";
export const META_PENDING_TTL_MS = 15 * 60 * 1000;

export interface MetaPendingConnection {
  uid: string;
  userAccessToken: string;
  pages: Array<{
    id: string;
    name: string;
    accessToken: string;
    instagramBusinessAccountId: string | null;
    instagramUsername: string | null;
  }>;
  grantedScopes: string[];
  declinedScopes: string[];
  capabilities: { inbox: boolean; publish: boolean };
  createdAt: number;
}

export async function writeMetaPending(subAccountId: string, pending: MetaPendingConnection): Promise<void> {
  await secretRef(subAccountId, META_PENDING_SECRET).set(pending);
}

/** The pending choice, or null when there is none or it has expired. */
export async function loadMetaPending(subAccountId: string, now = Date.now()): Promise<MetaPendingConnection | null> {
  const snap = await secretRef(subAccountId, META_PENDING_SECRET).get();
  const data = snap.data() as MetaPendingConnection | undefined;
  if (!data || typeof data.createdAt !== "number" || now - data.createdAt > META_PENDING_TTL_MS) return null;
  return data;
}

export async function clearMetaPending(subAccountId: string): Promise<void> {
  await secretRef(subAccountId, META_PENDING_SECRET).delete();
}

export async function writeMetaSecrets(
  subAccountId: string,
  secrets: MetaSecrets,
): Promise<void> {
  await secretRef(subAccountId, META_SECRET).set(
    { ...secrets, updatedAt: FieldValue.serverTimestamp() },
    { merge: true },
  );
}

export async function loadMetaSecrets(
  subAccountId: string,
): Promise<MetaSecrets | null> {
  const snap = await secretRef(subAccountId, META_SECRET).get();
  const data = snap.data();
  const token = data?.pageAccessToken;
  if (typeof token === "string" && token) {
    const userToken = data?.userAccessToken;
    const obtainedAt = data?.userTokenObtainedAt;
    return {
      pageAccessToken: token,
      ...(typeof userToken === "string" && userToken
        ? { userAccessToken: userToken }
        : {}),
      ...(typeof obtainedAt === "number"
        ? { userTokenObtainedAt: obtainedAt }
        : {}),
    };
  }

  return migrateInlineSecret<MetaSecrets>({
    subAccountId,
    secretName: META_SECRET,
    parentField: "metaConfig",
    inlineFields: ["pageAccessToken"],
    extract: (legacy) => {
      const value = legacy.pageAccessToken;
      return typeof value === "string" && value
        ? { pageAccessToken: value }
        : null;
    },
  });
}

export async function deleteMetaSecrets(subAccountId: string): Promise<void> {
  await secretRef(subAccountId, META_SECRET).delete();
}

// ---------------------------------------------------------------------------
// Authorized external calendar connections
// ---------------------------------------------------------------------------

export type CalendarProvider = "google" | "outlook";

export interface CalendarSecrets {
  provider: CalendarProvider;
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
}

export async function writeCalendarSecrets(
  subAccountId: string,
  secrets: CalendarSecrets,
): Promise<void> {
  await secretRef(subAccountId, `calendar-${secrets.provider}`).set(
    { ...secrets, updatedAt: FieldValue.serverTimestamp() },
    { merge: true },
  );
}

export async function loadCalendarSecrets(
  subAccountId: string,
  provider: CalendarProvider,
): Promise<CalendarSecrets | null> {
  const snap = await secretRef(subAccountId, `calendar-${provider}`).get();
  const data = snap.data();
  if (
    typeof data?.accessToken === "string" &&
    typeof data?.refreshToken === "string"
  ) {
    return {
      provider,
      accessToken: data.accessToken,
      refreshToken: data.refreshToken,
      expiresAt: toEpochMillis(data.expiresAt) ?? 0,
    };
  }
  return null;
}

export async function deleteCalendarSecrets(
  subAccountId: string,
  provider: CalendarProvider,
): Promise<void> {
  await secretRef(subAccountId, `calendar-${provider}`).delete();
}

// ---------------------------------------------------------------------------
// IDX Broker — Platinum API access key
// ---------------------------------------------------------------------------

export interface IdxSecrets {
  accessKey: string;
}

export async function writeIdxSecrets(
  subAccountId: string,
  secrets: IdxSecrets,
): Promise<void> {
  await secretRef(subAccountId, IDX_SECRET).set(
    { ...secrets, updatedAt: FieldValue.serverTimestamp() },
    { merge: true },
  );
}

export async function loadIdxSecrets(
  subAccountId: string,
): Promise<IdxSecrets | null> {
  const snap = await secretRef(subAccountId, IDX_SECRET).get();
  const key = snap.data()?.accessKey;
  if (typeof key === "string" && key) return { accessKey: key };

  return migrateInlineSecret<IdxSecrets>({
    subAccountId,
    secretName: IDX_SECRET,
    parentField: "idxConfig",
    inlineFields: ["accessKey"],
    // Same reason as Meta above: `connected` was derived from the key's presence.
    publicPatch: { "idxConfig.connected": true },
    extract: (legacy) => {
      const value = legacy.accessKey;
      return typeof value === "string" && value ? { accessKey: value } : null;
    },
  });
}

export async function deleteIdxSecrets(subAccountId: string): Promise<void> {
  await secretRef(subAccountId, IDX_SECRET).delete();
}

// ---------------------------------------------------------------------------
// Twilio — the dedicated-number auth token
// ---------------------------------------------------------------------------

export const TWILIO_SECRET = "twilio";

export interface TwilioSecrets {
  /** Twilio auth token: sends SMS/WhatsApp as the business and verifies
   *  inbound webhook signatures. Never on the member-readable parent doc. */
  authToken: string;
}

export async function writeTwilioSecrets(
  subAccountId: string,
  secrets: TwilioSecrets,
): Promise<void> {
  await secretRef(subAccountId, TWILIO_SECRET).set(
    { ...secrets, updatedAt: FieldValue.serverTimestamp() },
    { merge: true },
  );
}

/**
 * Reads the auth token, lazily migrating a legacy inline
 * `twilioConfig.authToken` off the parent doc (stamping the public
 * `twilioConfig.authTokenSet` marker in the same write so "configured" checks
 * keep passing).
 */
export async function loadTwilioSecrets(
  subAccountId: string,
): Promise<TwilioSecrets | null> {
  const snap = await secretRef(subAccountId, TWILIO_SECRET).get();
  const token = snap.data()?.authToken;
  if (typeof token === "string" && token) return { authToken: token };

  return migrateInlineSecret<TwilioSecrets>({
    subAccountId,
    secretName: TWILIO_SECRET,
    parentField: "twilioConfig",
    inlineFields: ["authToken"],
    publicPatch: { "twilioConfig.authTokenSet": true },
    extract: (legacy) => {
      const value = legacy.authToken;
      return typeof value === "string" && value ? { authToken: value } : null;
    },
  });
}

export async function deleteTwilioSecrets(subAccountId: string): Promise<void> {
  await secretRef(subAccountId, TWILIO_SECRET).delete();
}

/**
 * Returns `cfg` with `authToken` filled from the secrets store. EVERY server
 * path that needs the token value (sending, signature checks, Twilio REST
 * calls, Vapi BYOC) goes through this — the parent doc no longer carries it.
 * The returned object is in-memory only: never write it back to the parent.
 */
export async function hydrateTwilioConfig<T extends { authToken?: string } | null | undefined>(
  subAccountId: string,
  cfg: T,
): Promise<T> {
  if (!cfg) return cfg;
  if (cfg.authToken) {
    // Legacy inline copy — migrate it off the parent, keep using the value.
    await loadTwilioSecrets(subAccountId).catch((err) =>
      console.error("[sub-account-secrets] twilio migration failed", subAccountId, err),
    );
    return cfg;
  }
  const secrets = await loadTwilioSecrets(subAccountId);
  return { ...cfg, authToken: secrets?.authToken ?? "" };
}

// ---------------------------------------------------------------------------
// A2P registration — the business EIN (tax ID)
// ---------------------------------------------------------------------------

export const A2P_SECRET = "a2p";

/** Stored server-only; the parent doc keeps just `einSet` + `einLast4`. */
export async function writeA2pEin(subAccountId: string, ein: string): Promise<void> {
  await getAdminDb()
    .doc(`subAccounts/${subAccountId}/secrets/${A2P_SECRET}`)
    .set({ ein, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
}

export async function loadA2pEin(subAccountId: string): Promise<string | null> {
  const snap = await getAdminDb()
    .doc(`subAccounts/${subAccountId}/secrets/${A2P_SECRET}`)
    .get();
  const ein = snap.data()?.ein;
  return typeof ein === "string" && ein ? ein : null;
}

// ---------------------------------------------------------------------------
// Direct Mail — the workspace's OWN Lob account (bring-your-own)
// ---------------------------------------------------------------------------

export const LOB_SECRET = "lob";

/**
 * Lob Test + Live API keys and webhook signing secrets for a workspace.
 * Stored server-only; the parent doc keeps just `directMailConfig`
 * (`testKeyLast4`, `liveKeyLast4`, `*WebhookSecretSet`). Fields omitted from
 * `patch` are left untouched, so saving a Live key never wipes the Test key.
 */
export async function writeLobSecrets(
  subAccountId: string,
  patch: Partial<import("@/types/direct-mail").LobSecrets>,
): Promise<void> {
  const payload: Record<string, unknown> = { updatedAt: FieldValue.serverTimestamp() };
  for (const [k, v] of Object.entries(patch)) {
    if (v !== undefined) payload[k] = v;
  }
  await secretRef(subAccountId, LOB_SECRET).set(payload, { merge: true });
}

export async function loadLobSecrets(
  subAccountId: string,
): Promise<import("@/types/direct-mail").LobSecrets> {
  const d = (await secretRef(subAccountId, LOB_SECRET).get()).data() ?? {};
  const str = (v: unknown) => (typeof v === "string" && v ? v : null);
  return {
    testApiKey: str(d.testApiKey),
    liveApiKey: str(d.liveApiKey),
    testWebhookSecret: str(d.testWebhookSecret),
    liveWebhookSecret: str(d.liveWebhookSecret),
  };
}
