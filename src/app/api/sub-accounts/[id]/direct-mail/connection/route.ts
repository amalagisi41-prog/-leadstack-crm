import "server-only";

import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebase/admin";
import { requireSubAccountAdmin } from "@/lib/auth/require-tenancy";
import { requireDirectMailEnabled } from "@/lib/direct-mail/gate";
import { last4, LobError, verifyLobKey } from "@/lib/direct-mail/lob-client";
import { checkKeyInput, classifyLobKeyError, FAILURE_FIXES, type DmConnectionError } from "@/lib/direct-mail/setup-guide";
import { loadLobSecrets, writeLobSecrets } from "@/lib/comms/sub-account-secrets";
import { LOB_TIERS } from "@/lib/direct-mail/rate-card";
import type { DirectMailConfig, LobSecrets, LobTier, MailAddress } from "@/types/direct-mail";

/**
 * The workspace's OWN Lob connection (bring-your-own account).
 *
 * POST body (every field optional; omitted = keep):
 *   { testApiKey, liveApiKey, testWebhookSecret, liveWebhookSecret, tier, sender }
 * Keys are verified against Lob before saving and stored only in
 * `subAccounts/{id}/secrets/lob`; the parent doc keeps last-4 + flags.
 *
 * Lob has no API to create webhooks, so the operator creates ONE webhook per
 * environment in their own Lob dashboard pointing at `webhookUrl` (returned by
 * GET) and pastes its signing secret here.
 *
 * DELETE clears the keys and secrets; campaigns + ledger are kept.
 */

function webhookUrl(subAccountId: string): string {
  const base = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") ?? "";
  return `${base}/api/webhooks/lob/${subAccountId}`;
}

function emptyConfig(): DirectMailConfig {
  return {
    connected: false,
    testKeyLast4: null,
    liveKeyLast4: null,
    testWebhookSecretSet: false,
    liveWebhookSecretSet: false,
    webhookVerifiedAt: null,
    tier: "developer",
    sender: null,
    connectedAt: null,
    updatedAt: null,
  };
}

function cleanSender(raw: unknown): MailAddress | null | "invalid" {
  if (raw === null) return null;
  if (!raw || typeof raw !== "object") return "invalid";
  const r = raw as Record<string, unknown>;
  const s = (k: string, max = 64) => (typeof r[k] === "string" ? (r[k] as string).trim().slice(0, max) : "");
  const out: MailAddress = {
    name: s("name", 40),
    company: s("company", 40) || undefined,
    line1: s("line1"),
    line2: s("line2") || undefined,
    city: s("city"),
    state: s("state", 2).toUpperCase(),
    zip: s("zip", 10),
  };
  if (!out.name || !out.line1 || !out.city || !/^[A-Z]{2}$/.test(out.state) || !/^\d{5}(-\d{4})?$/.test(out.zip)) {
    return "invalid";
  }
  return out;
}

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id: subAccountId } = await ctx.params;
  const access = await requireSubAccountAdmin(request, subAccountId);
  if (access instanceof NextResponse) return access;
  const gate = await requireDirectMailEnabled(subAccountId);
  if (!gate.ok) return gate.response;
  return NextResponse.json({
    config: gate.sub.directMailConfig ?? emptyConfig(),
    webhookUrl: webhookUrl(subAccountId),
    webhookEvents: [
      "postcard.created",
      "postcard.rendered_pdf",
      "postcard.in_transit",
      "postcard.in_local_area",
      "postcard.processed_for_delivery",
      "postcard.delivered",
      "postcard.re-routed",
      "postcard.returned_to_sender",
      "postcard.failed",
      "letter.created",
      "letter.rendered_pdf",
      "letter.in_transit",
      "letter.in_local_area",
      "letter.processed_for_delivery",
      "letter.delivered",
      "letter.re-routed",
      "letter.returned_to_sender",
      "letter.failed",
    ],
  });
}

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id: subAccountId } = await ctx.params;
  const access = await requireSubAccountAdmin(request, subAccountId);
  if (access instanceof NextResponse) return access;
  const gate = await requireDirectMailEnabled(subAccountId);
  if (!gate.ok) return gate.response;

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const current = gate.sub.directMailConfig ?? emptyConfig();
  const next: DirectMailConfig = { ...current, updatedAt: FieldValue.serverTimestamp() };
  const secretPatch: Partial<LobSecrets> = {};

  // A failed attempt is recorded with its named cause so the checklist and
  // Zack can give the specific fix; the key itself is never stored or echoed.
  const failWith = async (fieldName: DmConnectionError["field"], code: DmConnectionError["code"], message: string) => {
    const lastConnectionError: DmConnectionError = { field: fieldName, code, message, at: new Date().toISOString() };
    await getAdminDb()
      .doc(`subAccounts/${subAccountId}`)
      .update({ "directMailConfig.lastConnectionError": lastConnectionError, updatedAt: FieldValue.serverTimestamp() })
      .catch(() => undefined);
    return NextResponse.json({ error: `${message} ${FAILURE_FIXES[code]}`, code }, { status: 400 });
  };

  const savedFields: DmConnectionError["field"][] = [];
  for (const env of ["test", "live"] as const) {
    const field = `${env}ApiKey` as const;
    const raw = body[field];
    if (raw === undefined || raw === "") continue;
    const checked = checkKeyInput(env, typeof raw === "string" ? raw : "");
    if (!checked.ok) return failWith(field, checked.code, checked.message);
    const key = checked.key;
    try {
      await verifyLobKey(key);
    } catch (err) {
      const e = err instanceof LobError ? err : new LobError("Lob rejected the key.", 0, null);
      const c = classifyLobKeyError(env, e.status, e.message);
      return failWith(field, c.code, c.message);
    }
    secretPatch[field] = key;
    savedFields.push(field);
    if (env === "test") next.testKeyLast4 = last4(key);
    else next.liveKeyLast4 = last4(key);
  }

  for (const env of ["test", "live"] as const) {
    const field = `${env}WebhookSecret` as const;
    const raw = body[field];
    if (raw === undefined || raw === "") continue;
    const secret = typeof raw === "string" ? raw.trim() : "";
    if (secret.length < 8 || secret.length > 200 || /\s/.test(secret)) {
      return failWith(field, "secret_invalid", "That webhook signing secret doesn't look right.");
    }
    secretPatch[field] = secret;
    savedFields.push(field);
    // A new secret may fix a signature mismatch; re-check from the next event.
    next.lastWebhookProblem = null;
    if (env === "test") next.testWebhookSecretSet = true;
    else next.liveWebhookSecretSet = true;
  }

  if (body.tier !== undefined) {
    if (!LOB_TIERS.includes(body.tier as LobTier)) {
      return NextResponse.json({ error: "Unknown Lob tier." }, { status: 400 });
    }
    next.tier = body.tier as LobTier;
  }

  if (body.sender !== undefined) {
    const sender = cleanSender(body.sender);
    if (sender === "invalid") {
      return NextResponse.json(
        { error: "Return address needs a name, street, city, 2-letter state, and ZIP." },
        { status: 400 },
      );
    }
    next.sender = sender;
  }

  if (Object.keys(secretPatch).length) await writeLobSecrets(subAccountId, secretPatch);
  if (next.lastConnectionError && savedFields.includes(next.lastConnectionError.field)) {
    next.lastConnectionError = null;
  }

  const secrets = await loadLobSecrets(subAccountId);
  next.connected = Boolean(secrets.testApiKey);
  if (next.connected && !current.connected) next.connectedAt = FieldValue.serverTimestamp();

  await getAdminDb()
    .doc(`subAccounts/${subAccountId}`)
    .update({ directMailConfig: next, updatedAt: FieldValue.serverTimestamp() });

  return NextResponse.json({ ok: true, webhookUrl: webhookUrl(subAccountId) });
}

export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id: subAccountId } = await ctx.params;
  const access = await requireSubAccountAdmin(request, subAccountId);
  if (access instanceof NextResponse) return access;
  const gate = await requireDirectMailEnabled(subAccountId);
  if (!gate.ok) return gate.response;

  await writeLobSecrets(subAccountId, {
    testApiKey: null,
    liveApiKey: null,
    testWebhookSecret: null,
    liveWebhookSecret: null,
  });
  const keep = gate.sub.directMailConfig;
  await getAdminDb()
    .doc(`subAccounts/${subAccountId}`)
    .update({
      directMailConfig: {
        ...emptyConfig(),
        tier: keep?.tier ?? "developer",
        sender: keep?.sender ?? null,
        setupAttestations: keep?.setupAttestations ?? {},
      },
      updatedAt: FieldValue.serverTimestamp(),
    });
  return NextResponse.json({ ok: true });
}
