import "server-only";

import { getAdminDb } from "@/lib/firebase/admin";
import { loadLobSecrets } from "@/lib/comms/sub-account-secrets";
import type { SubAccountDoc } from "@/types";
import { keyEnvironment, LobError, verifyLobKey } from "./lob-client";
import { classifyLobKeyError, computeDirectMailSetup, type DmSetupProgress } from "./setup-guide";

export function directMailWebhookUrl(subAccountId: string): string {
  const base = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") ?? "";
  return `${base}/api/webhooks/lob/${subAccountId}`;
}

export function directMailPaths(subAccountId: string) {
  return {
    settings: `/sa/${subAccountId}/dashboard/settings`,
    newCampaign: `/sa/${subAccountId}/marketing/direct-mail`,
  };
}

function iso(v: unknown): string | null {
  if (!v) return null;
  if (typeof v === "string") return v;
  const t = v as { toDate?: () => Date };
  return typeof t.toDate === "function" ? t.toDate().toISOString() : null;
}

/** When this workspace's first Test campaign reached Lob, if ever. */
async function firstTestSendAt(subAccountId: string): Promise<string | null> {
  const snap = await getAdminDb()
    .collection("mailCampaigns")
    .where("subAccountId", "==", subAccountId)
    .limit(200)
    .get();
  const sent = snap.docs
    .map((d) => d.data())
    .filter((c) => c.environment === "test" && Number(c.totals?.submitted ?? 0) > 0)
    .map((c) => iso(c.submittedAt) ?? iso(c.updatedAt))
    .filter((v): v is string => Boolean(v))
    .sort();
  return sent[0] ?? null;
}

/** Reads the workspace's real Direct Mail setup state. */
export async function loadDirectMailSetup(subAccountId: string, sub: SubAccountDoc): Promise<DmSetupProgress> {
  const c = sub.directMailConfig;
  return computeDirectMailSetup(
    {
      connected: c?.connected,
      testKeyLast4: c?.testKeyLast4 ?? null,
      liveKeyLast4: c?.liveKeyLast4 ?? null,
      testWebhookSecretSet: c?.testWebhookSecretSet,
      liveWebhookSecretSet: c?.liveWebhookSecretSet,
      webhookVerified: Boolean(c?.webhookVerifiedAt),
      senderSet: Boolean(c?.sender),
      attestations: c?.setupAttestations,
      lastConnectionError: c?.lastConnectionError ?? null,
      lastWebhookProblem: c?.lastWebhookProblem ?? null,
      lastDebuggerEventAt: c?.lastDebuggerEventAt ?? null,
      testCampaignSentAt: await firstTestSendAt(subAccountId),
    },
    directMailPaths(subAccountId),
  );
}

/**
 * Re-checks the stored keys with Lob right now. Returns a plain sentence of
 * the actual result for each key; never reads or returns the key itself.
 */
export async function liveCheckLobKeys(subAccountId: string): Promise<string> {
  const secrets = await loadLobSecrets(subAccountId);
  const out: string[] = [];
  for (const env of ["test", "live"] as const) {
    const key = env === "test" ? secrets.testApiKey : secrets.liveApiKey;
    const label = env === "test" ? "Test key" : "Live key";
    if (!key) {
      out.push(`${label}: none saved.`);
      continue;
    }
    if (keyEnvironment(key) !== env) {
      out.push(`${label}: the saved key is for the wrong environment.`);
      continue;
    }
    try {
      await verifyLobKey(key);
      out.push(`${label}: Lob accepted it just now.`);
    } catch (err) {
      const e = err instanceof LobError ? err : new LobError("Lob rejected it.", 0, null);
      out.push(`${label}: ${classifyLobKeyError(env, e.status, e.message).message}`);
    }
  }
  return out.join(" ");
}
