import "server-only";

import twilio, { type Twilio } from "twilio";
import { getAdminDb } from "@/lib/firebase/admin";
import { hydrateTwilioConfig } from "@/lib/comms/sub-account-secrets";
import type { SubAccountDoc, TwilioConfig } from "@/types";

/**
 * Resolve only the workspace's own Twilio account and number. AgentStack is
 * the ISV; customer workspaces must never send through a shared platform
 * sender. Platform credentials are provision-only and are not used here.
 */

const _saClientCache = new Map<string, Twilio>();

export type TwilioMode = "dedicated";

export interface ResolvedTwilio {
  client: Twilio;
  fromNumber: string;
  mode: TwilioMode;
  /** Populated only in dedicated mode — useful for inbound signature checks. */
  authToken: string;
  accountSid: string;
}

function hasToken(cfg: TwilioConfig): boolean {
  return !!cfg.authToken || cfg.authTokenSet === true;
}

export function subAccountTwilioIsConfigured(
  cfg: TwilioConfig | null | undefined,
): boolean {
  return !!cfg?.enabled && !!cfg.accountSid && hasToken(cfg) && !!cfg.fromNumber;
}

/**
 * WhatsApp reuses the sub-account's dedicated Twilio credentials (the same
 * accountSid + authToken used for SMS) and adds a dedicated WhatsApp sender
 * number. So "WhatsApp configured" means: dedicated Twilio is enabled AND a
 * `whatsappFromNumber` has been set. There is no shared-env-var fallback for
 * WhatsApp — it's per-sub-account only.
 */
export function subAccountWhatsappIsConfigured(
  cfg: TwilioConfig | null | undefined,
): boolean {
  return (
    !!cfg?.enabled &&
    !!cfg.accountSid &&
    hasToken(cfg) &&
    !!cfg.whatsappFromNumber
  );
}

/**
 * Twilio addresses WhatsApp endpoints as `whatsapp:+E164`. This normalises a
 * raw E.164 number (or an already-prefixed value) to the prefixed form,
 * idempotently — safe to call on values that already carry the prefix.
 */
export function toWhatsappAddress(numberOrAddress: string): string {
  const bare = numberOrAddress.startsWith("whatsapp:")
    ? numberOrAddress.slice("whatsapp:".length)
    : numberOrAddress;
  return `whatsapp:${bare.trim()}`;
}

/** Strip the `whatsapp:` prefix Twilio puts on inbound From/To params. */
export function stripWhatsappPrefix(address: string): string {
  return address.startsWith("whatsapp:")
    ? address.slice("whatsapp:".length)
    : address;
}

/**
 * Build a Twilio client for ad-hoc API calls (e.g. validating creds the
 * operator just typed). Doesn't touch the cache — the caller is responsible
 * for whatever lifecycle they want.
 */
export function buildTwilioClient(accountSid: string, authToken: string): Twilio {
  return twilio(accountSid, authToken);
}

/**
 * Resolve the right Twilio client for a sub-account.
 *
 * @param subAccountId  the sub-account id
 * @param subAccount    optionally pre-fetched sub-account doc to skip a read
 *                      (call sites that already have the doc save a roundtrip)
 *
 * Throws when this workspace has no dedicated Twilio account and sender.
 */
export async function getTwilioForSubAccount(
  subAccountId: string,
  subAccount?: SubAccountDoc | null,
): Promise<ResolvedTwilio> {
  let cfg = subAccount?.twilioConfig ?? null;
  if (!subAccount) {
    const data = (
      await getAdminDb().doc(`subAccounts/${subAccountId}`).get()
    ).data() as SubAccountDoc | undefined;
    cfg = data?.twilioConfig ?? null;
  }

  if (subAccountTwilioIsConfigured(cfg) && cfg) {
    cfg = await hydrateTwilioConfig(subAccountId, cfg);
    if (!cfg?.authToken) {
      // Never silently fall back to the shared sender for a dedicated number.
      throw new Error(
        "This workspace's Twilio auth token is missing. Re-save it under Settings → SMS.",
      );
    }
  }
  if (subAccountTwilioIsConfigured(cfg) && cfg && cfg.authToken) {
    let client = _saClientCache.get(subAccountId);
    if (!client) {
      client = twilio(cfg.accountSid, cfg.authToken);
      _saClientCache.set(subAccountId, client);
    }
    return {
      client,
      fromNumber: cfg.fromNumber,
      mode: "dedicated",
      authToken: cfg.authToken,
      accountSid: cfg.accountSid,
    };
  }

  throw new Error(
    "This workspace does not have its own Twilio number connected yet. Complete AgentStack's texting setup or connect your own Twilio account under Settings → SMS.",
  );
}

/**
 * Drop a cached Twilio client for a sub-account. Call after the operator
 * rotates creds or disables the dedicated config so the next send picks up
 * the new state.
 */
export function invalidateSubAccountTwilioCache(subAccountId: string): void {
  _saClientCache.delete(subAccountId);
}

/**
 * Workspace-scoped send; never falls back to AgentStack's platform account.
 */
export async function sendSmsForSubAccount({
  subAccountId,
  subAccount,
  to,
  body,
}: {
  subAccountId: string;
  subAccount?: SubAccountDoc | null;
  to: string;
  body: string;
}): Promise<{ sid: string; mode: TwilioMode; from: string }> {
  const resolved = await getTwilioForSubAccount(subAccountId, subAccount);
  const msg = await resolved.client.messages.create({
    from: resolved.fromNumber,
    to,
    body,
  });
  return { sid: msg.sid, mode: resolved.mode, from: resolved.fromNumber };
}

/**
 * Sub-account WhatsApp send over Twilio. Reuses the sub-account's dedicated
 * Twilio client (same creds as SMS) but sends from the `whatsappFromNumber`
 * with both addresses carrying the `whatsapp:` prefix. There is no shared
 * fallback — throws if WhatsApp isn't configured for the sub-account.
 *
 * The 24-hour session-window compliance check is NOT done here — callers
 * (the AI orchestrator + the manual-send route) enforce it before calling,
 * because they have the contact's last-inbound timestamp in hand.
 */
export async function sendWhatsappForSubAccount({
  subAccountId,
  subAccount,
  to,
  body,
}: {
  subAccountId: string;
  subAccount?: SubAccountDoc | null;
  to: string;
  body: string;
}): Promise<{ sid: string; from: string }> {
  let cfg = subAccount?.twilioConfig ?? null;
  if (!subAccount) {
    const snap = await getAdminDb().doc(`subAccounts/${subAccountId}`).get();
    cfg = (snap.data() as SubAccountDoc | undefined)?.twilioConfig ?? null;
  }
  if (!subAccountWhatsappIsConfigured(cfg) || !cfg?.whatsappFromNumber) {
    throw new Error(
      "WhatsApp is not configured for this sub-account. Set a WhatsApp sender number under Settings → SMS.",
    );
  }
  // cfg.enabled is true (checked above), so this resolves to the dedicated
  // client built from the sub-account's own Twilio creds.
  const resolved = await getTwilioForSubAccount(subAccountId, subAccount);
  const from = toWhatsappAddress(cfg.whatsappFromNumber);
  const msg = await resolved.client.messages.create({
    from,
    to: toWhatsappAddress(to),
    body,
  });
  return { sid: msg.sid, from };
}

/**
 * Sub-account WhatsApp TEMPLATE send over Twilio. Unlike the freeform
 * `sendWhatsappForSubAccount`, this sends a pre-approved template by
 * referencing its Twilio `contentSid` + positional variable values — the
 * only compliant way to message outside the 24h session window.
 *
 * `contentVariables` is an ordered array: index 0 fills {{1}}, index 1 fills
 * {{2}}, etc. We convert it to Twilio's `{ "1": "...", "2": "..." }` JSON form.
 * Caller is responsible for resolving merge tags into the values + confirming
 * the template is approved.
 */
export async function sendWhatsappTemplateForSubAccount({
  subAccountId,
  subAccount,
  to,
  contentSid,
  contentVariables,
}: {
  subAccountId: string;
  subAccount?: SubAccountDoc | null;
  to: string;
  contentSid: string;
  contentVariables: string[];
}): Promise<{ sid: string; from: string }> {
  let cfg = subAccount?.twilioConfig ?? null;
  if (!subAccount) {
    const snap = await getAdminDb().doc(`subAccounts/${subAccountId}`).get();
    cfg = (snap.data() as SubAccountDoc | undefined)?.twilioConfig ?? null;
  }
  if (!subAccountWhatsappIsConfigured(cfg) || !cfg?.whatsappFromNumber) {
    throw new Error(
      "WhatsApp is not configured for this sub-account. Set a WhatsApp sender number under Settings → SMS.",
    );
  }
  const resolved = await getTwilioForSubAccount(subAccountId, subAccount);
  const from = toWhatsappAddress(cfg.whatsappFromNumber);
  // Twilio wants a positional map keyed by string indices, JSON-encoded.
  const varMap: Record<string, string> = {};
  contentVariables.forEach((v, i) => {
    varMap[String(i + 1)] = v;
  });
  const msg = await resolved.client.messages.create({
    from,
    to: toWhatsappAddress(to),
    contentSid,
    contentVariables: JSON.stringify(varMap),
  });
  return { sid: msg.sid, from };
}
