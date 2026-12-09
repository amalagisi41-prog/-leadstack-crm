import "server-only";

/**
 * Platform (AgentStack-owned) Twilio configuration — READ ONLY.
 *
 * Contract (docs/AGENTSTACK_ISV_TWILIO_ARCHITECTURE.md):
 *   TWILIO_ACCOUNT_SID       Config — plain account identifier
 *   TWILIO_API_KEY_SID       Secret — Standard API key, first half
 *   TWILIO_API_KEY_SECRET    Secret — Standard API key, second half
 *
 * There is no auth token and no shared sender number. Platform credentials
 * are never used to send customer traffic, and nothing here creates
 * subaccounts, buys numbers or sends messages. Provisioning is not live, so
 * "credentials set" is the most this module can ever report.
 */

export const PLATFORM_TWILIO_ENV = {
  accountSid: "TWILIO_ACCOUNT_SID",
  apiKeySid: "TWILIO_API_KEY_SID",
  apiKeySecret: "TWILIO_API_KEY_SECRET",
} as const;

export interface PlatformTwilioStatus {
  /** True only when all three values are present and non-blank. */
  configured: boolean;
  /** Names of the missing variables (names only, never values). */
  missing: string[];
  /** Last four characters of the account SID, or null when unset. */
  accountSidMasked: string | null;
}

type Env = Record<string, string | undefined>;

function present(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

export function platformTwilioStatus(env: Env = process.env): PlatformTwilioStatus {
  const accountSid = present(env[PLATFORM_TWILIO_ENV.accountSid]);
  const missing: string[] = [];
  if (!accountSid) missing.push(PLATFORM_TWILIO_ENV.accountSid);
  if (!present(env[PLATFORM_TWILIO_ENV.apiKeySid])) missing.push(PLATFORM_TWILIO_ENV.apiKeySid);
  if (!present(env[PLATFORM_TWILIO_ENV.apiKeySecret])) missing.push(PLATFORM_TWILIO_ENV.apiKeySecret);
  return {
    configured: missing.length === 0,
    missing,
    accountSidMasked: accountSid ? `…${accountSid.slice(-4)}` : null,
  };
}
