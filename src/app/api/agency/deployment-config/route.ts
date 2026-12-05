import "server-only";

import { NextResponse } from "next/server";
import { metaAppConfigured, metaRedirectUri, metaWebhookVerifyToken } from "@/lib/comms/meta";
import { emailIsConfigured } from "@/lib/comms/resend";

/**
 * Reports which OPTIONAL deployment-level integrations have their env vars
 * configured, so client UIs can disable controls that can't work yet (rather
 * than letting an agency owner enable a feature that has no backing creds).
 *
 * Returns only non-sensitive booleans — no secrets, no tenant data. Gated by
 * the middleware (this path isn't public, so only authenticated users reach
 * it); we additionally require the forwarded uid header.
 */
export async function GET(request: Request) {
  if (!request.headers.get("x-user-uid")) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }
  return NextResponse.json({
    ok: true,
    // META_APP_ID + META_APP_SECRET present — required for the FB/IG inbox AND
    // the Social Planner (both ride one Meta connection).
    metaConfigured: metaAppConfigured(),
    // The one redirect URI + webhook URL to register in the Meta app, and
    // whether the webhook verify token is set. URLs are public; no secrets.
    meta: {
      callbackUrl: metaRedirectUri(new URL(request.url).origin),
      webhookUrl: `${(process.env.NEXT_PUBLIC_APP_URL || new URL(request.url).origin).replace(/\/$/, "")}/api/webhooks/meta`,
      webhookVerifyTokenSet: !!metaWebhookVerifyToken(),
      stateSecretSet: !!process.env.AUTOMATIONS_TOKEN_SECRET,
    },
    // RESEND_API_KEY + EMAIL_FROM present — required by the workflow Send email
    // + Internal notification steps. Lets the builder flag steps that can't run.
    emailConfigured: emailIsConfigured(),
  });
}
