import "server-only";

import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebase/admin";
import { loadLobSecrets } from "@/lib/comms/sub-account-secrets";
import { verifyLobSignature } from "@/lib/direct-mail/tokens";
import { applyLobEvent, type LobEventPayload } from "@/lib/direct-mail/webhook-handler";

/**
 * Lob delivery events for ONE workspace. The workspace creates this webhook
 * in its own Lob dashboard (Lob has no create-webhook API) and pastes the
 * signing secret into Direct Mail settings. Each request must carry a valid
 * `Lob-Signature` for that workspace's Test or Live secret.
 *
 * Lob's dashboard Debugger signs its sample events with the literal word
 * "secret". Those are accepted ONLY when the workspace's real secrets don't
 * match, ONLY for pieces sent with a Test key, and are recorded as MOCK —
 * never as a real delivery state on live mail.
 *
 * Always 200 after verification so Lob doesn't retry-storm on a piece we
 * don't know; 401 on a bad signature.
 */
export async function POST(request: Request, ctx: { params: Promise<{ subAccountId: string }> }) {
  const { subAccountId } = await ctx.params;
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(subAccountId)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const rawBody = await request.text();
  const signature = request.headers.get("lob-signature");
  const timestamp = request.headers.get("lob-signature-timestamp");

  const secrets = await loadLobSecrets(subAccountId);
  const real = [secrets.testWebhookSecret, secrets.liveWebhookSecret].filter(
    (s): s is string => Boolean(s),
  );
  const isReal = real.some((secret) => verifyLobSignature({ rawBody, signature, timestamp, secret }));
  const isDebugger =
    !isReal && Boolean(secrets.testWebhookSecret) &&
    verifyLobSignature({ rawBody, signature, timestamp, secret: "secret" });
  if (!isReal && !isDebugger) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  let event: LobEventPayload;
  try {
    event = JSON.parse(rawBody) as LobEventPayload;
  } catch {
    return NextResponse.json({ ok: true, ignored: "unparseable" });
  }

  if (isDebugger) {
    // Debugger events may only touch Test-environment pieces.
    const meta = event.body?.metadata ?? {};
    if (meta.agentstack_campaign) {
      const c = await getAdminDb().doc(`mailCampaigns/${meta.agentstack_campaign}`).get();
      if (c.data()?.environment !== "test") {
        return NextResponse.json({ ok: true, ignored: "debugger events only apply to test pieces" });
      }
    }
  }

  const result = await applyLobEvent({ subAccountId, event, mock: isDebugger });

  if (isReal) {
    const ref = getAdminDb().doc(`subAccounts/${subAccountId}`);
    const sub = (await ref.get()).data();
    if (sub?.directMailConfig && !sub.directMailConfig.webhookVerifiedAt) {
      await ref.update({ "directMailConfig.webhookVerifiedAt": FieldValue.serverTimestamp() });
    }
  }
  return NextResponse.json({ ok: true, ...result });
}
