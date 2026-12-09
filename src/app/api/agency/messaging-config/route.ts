import "server-only";

import { NextResponse } from "next/server";
import { getAdminAuth } from "@/lib/firebase/admin";
import { emailIsConfigured } from "@/lib/comms/resend";
import { isDeploymentOperatorEmail } from "@/lib/auth/operator";
import { platformTwilioStatus } from "@/lib/comms/platform-twilio";
import type { AgencyRole, MemberStatus } from "@/types";

/**
 * Agency-owner-only, READ-ONLY view of platform email configuration. Customer
 * workspaces never use the platform Twilio account as a sender.
 */

export const dynamic = "force-dynamic";

interface CallerClaims {
  agencyRole?: AgencyRole | null;
  agencyId?: string | null;
  status?: MemberStatus;
}

function present(v: string | undefined): boolean {
  return !!v?.trim();
}

function trimOrNull(v: string | undefined): string | null {
  return v?.trim() || null;
}

export async function GET(request: Request) {
  const uid = request.headers.get("x-user-uid");
  if (!uid) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }
  const record = await getAdminAuth().getUser(uid);
  const claims = (record.customClaims ?? {}) as CallerClaims;
  if (claims.status !== "active") {
    return NextResponse.json({ error: "Account inactive" }, { status: 403 });
  }
  if (claims.agencyRole !== "owner") {
    return NextResponse.json({ error: "Agency owner only" }, { status: 403 });
  }

  const internal = isDeploymentOperatorEmail(record.email);
  // Read from env presence only. "Configured" means credentials are set;
  // provisioning is still unavailable, so the UI must not say it works.
  const twilio = platformTwilioStatus();
  return NextResponse.json({
    internal,
    sms: {
      configured: twilio.configured,
      fromNumber: null,
      accountSidMasked: internal ? twilio.accountSidMasked : null,
      authTokenSet: null,
    },
    email: {
      configured: emailIsConfigured(),
      fromAddress: trimOrNull(process.env.EMAIL_FROM),
      apiKeySet: internal ? present(process.env.RESEND_API_KEY) : null,
    },
  });
}
