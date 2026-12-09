import "server-only";

import twilio from "twilio";
import { platformTwilioStatus, PLATFORM_TWILIO_ENV } from "@/lib/comms/platform-twilio";

/**
 * Phase 3 provisioning, behind a disabled flag (Prompt 35, reply B).
 *
 * Nothing here buys a number, submits a registration or sends a message.
 * Creating a workspace subaccount is the only write, and it runs only when
 * TWILIO_PROVISIONING_ENABLED=1 AND the platform credentials are present.
 * Number purchase is deliberately absent until the operator confirms it.
 */

export const PROVISIONING_FLAG = "TWILIO_PROVISIONING_ENABLED";

type Env = Record<string, string | undefined>;

export interface ProvisioningAvailability {
  available: boolean;
  /** Plain-language reason shown to operators and in logs. Never a value. */
  reason: string;
}

export function provisioningAvailability(env: Env = process.env): ProvisioningAvailability {
  if (env[PROVISIONING_FLAG]?.trim() !== "1") {
    return { available: false, reason: "Provisioning is not live yet." };
  }
  const platform = platformTwilioStatus(env);
  if (!platform.configured) {
    return {
      available: false,
      reason: `Platform Twilio credentials are missing: ${platform.missing.join(", ")}.`,
    };
  }
  return { available: true, reason: "Provisioning is enabled." };
}

/** Last four characters only, for logs and reports. */
export function sidLast4(sid: string): string {
  return `…${sid.slice(-4)}`;
}

/**
 * Create one subaccount under the platform account for one workspace.
 * Throws when provisioning is unavailable, so callers cannot bypass the flag.
 */
export async function createWorkspaceSubaccount(
  workspaceName: string,
  env: Env = process.env
): Promise<{ sidLast4: string }> {
  const gate = provisioningAvailability(env);
  if (!gate.available) throw new Error(gate.reason);
  const accountSid = env[PLATFORM_TWILIO_ENV.accountSid]!.trim();
  const apiKeySid = env[PLATFORM_TWILIO_ENV.apiKeySid]!.trim();
  const apiKeySecret = env[PLATFORM_TWILIO_ENV.apiKeySecret]!.trim();
  const client = twilio(apiKeySid, apiKeySecret, { accountSid });
  const friendlyName = `AgentStack workspace: ${workspaceName}`.slice(0, 64);
  const account = await client.api.v2010.accounts.create({ friendlyName });
  return { sidLast4: sidLast4(account.sid) };
}
