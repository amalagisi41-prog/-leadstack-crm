import "server-only";

import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebase/admin";
import { requireSubAccountAdmin } from "@/lib/auth/require-tenancy";
import { requireDirectMailEnabled } from "@/lib/direct-mail/gate";
import { keyEnvironment, last4, LobError, verifyLobKey } from "@/lib/direct-mail/lob-client";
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

  for (const env of ["test", "live"] as const) {
    const field = `${env}ApiKey` as const;
    const raw = body[field];
    if (raw === undefined || raw === "") continue;
    const key = typeof raw === "string" ? raw.trim() : "";
    if (keyEnvironment(key) !== env) {
      return NextResponse.json(
        { error: `That doesn't look like a Lob ${env === "test" ? "Test" : "Live"} secret API key (it should start with "${env}_").` },
        { status: 400 },
      );
    }
    try {
      await verifyLobKey(key);
    } catch (err) {
      const msg = err instanceof LobError ? err.message : "Lob rejected the key.";
      return NextResponse.json({ error: `Lob didn't accept the ${env} key: ${msg}` }, { status: 400 });
    }
    secretPatch[field] = key;
    if (env === "test") next.testKeyLast4 = last4(key);
    else next.liveKeyLast4 = last4(key);
  }

  for (const env of ["test", "live"] as const) {
    const field = `${env}WebhookSecret` as const;
    const raw = body[field];
    if (raw === undefined || raw === "") continue;
    const secret = typeof raw === "string" ? raw.trim() : "";
    if (secret.length < 8 || secret.length > 200) {
      return NextResponse.json({ error: "That webhook signing secret doesn't look right." }, { status: 400 });
    }
    secretPatch[field] = secret;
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
      directMailConfig: { ...emptyConfig(), tier: keep?.tier ?? "developer", sender: keep?.sender ?? null },
      updatedAt: FieldValue.serverTimestamp(),
    });
  return NextResponse.json({ ok: true });
}
