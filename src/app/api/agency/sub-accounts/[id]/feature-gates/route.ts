import "server-only";

import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebase/admin";
import { requireSubAccountMember } from "@/lib/auth/require-tenancy";
import { removeSendingDomain } from "@/lib/comms/resend-domains";
import { metaAppConfigured } from "@/lib/comms/meta";
import { subAccountMayUseDirectMail } from "@/lib/direct-mail/gate";
import {
  addOnKeyForGateField,
  isUnbilled,
  syncAddOnSubscriptionItem,
  type AddOnSyncResult,
} from "@/lib/stripe/add-on-sync";
import type { AgencyDoc, ResendConfig } from "@/types";

/**
 * Agency-only feature gates per sub-account. Each gate is a boolean toggle
 * the agency owner controls. The payload is shaped as an object so
 * gates can be set independently (only the fields you send get applied)
 * or together in one round-trip from the Manage dialog.
 *
 * Today's gates:
 *   - `emailDomainEnabled` — dedicated Resend sending domain. Disabling
 *     tears down the verified domain (frees the Resend slot) and clears
 *     `resendConfig` so sends fall back to EMAIL_FROM immediately.
 *   - `apiAccessEnabled` — the public API (v1). Disabling 403s every
 *     `/api/v1/*` request and blocks new key / webhook mints, but
 *     PRESERVES existing keys + subscriptions so re-enabling resumes
 *     them instantly (no painful re-rotation of Zapier integrations).
 *   - `metaInboxEnabled` — preview master switch for the Facebook Messenger +
 *     Instagram DM inbox channels. Pure toggle today (no consumer slices
 *     yet) so the feature stays inert + invisible while off.
 *   - `idxEnabled` — IDX Listings (realtor MLS search powered by the
 *     sub-account's own IDX Broker account). Disabling locks the Settings
 *     credential section, the sync job, and the public /idx/* pages +
 *     inquire route, but preserves `idxConfig` + synced listings.
 *
 * Auth: agency owner only (requireSubAccountMember + role check). Sub-account
 * admins can NOT flip their own gates — the whole point is that the agency
 * controls what its tenants can do.
 */

interface PatchBody {
  emailDomainEnabled?: boolean;
  apiAccessEnabled?: boolean;
  broadcastsEnabled?: boolean;
  quotesEnabled?: boolean;
  outboundVoiceEnabled?: boolean;
  whatsappEnabled?: boolean;
  metaInboxEnabled?: boolean;
  websiteEnabled?: boolean;
  websiteStudioEnabled?: boolean;
  socialPlannerEnabled?: boolean;
  communityEnabled?: boolean;
  directMailEnabled?: boolean;
  idxEnabled?: boolean;
  // "Hide instead of lock" overrides for the sidebar-gated features.
  // Only take effect while the matching gate is off. See `*HiddenWhenDisabled`
  // on SubAccountDoc.
  broadcastsHiddenWhenDisabled?: boolean;
  websiteHiddenWhenDisabled?: boolean;
  socialPlannerHiddenWhenDisabled?: boolean;
  communityHiddenWhenDisabled?: boolean;
  idxHiddenWhenDisabled?: boolean;
}

export async function PATCH(
  request: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id: subAccountId } = await ctx.params;
  const access = await requireSubAccountMember(request, subAccountId);
  if (access instanceof NextResponse) return access;
  if (access.subAccountRole !== "agencyOwner") {
    return NextResponse.json(
      { error: "Agency owner only" },
      { status: 403 },
    );
  }

  let body: PatchBody;
  try {
    body = (await request.json()) as PatchBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const wantsEmail = typeof body.emailDomainEnabled === "boolean";
  const wantsApi = typeof body.apiAccessEnabled === "boolean";
  const wantsBroadcasts = typeof body.broadcastsEnabled === "boolean";
  const wantsQuotes = typeof body.quotesEnabled === "boolean";
  const wantsOutboundVoice = typeof body.outboundVoiceEnabled === "boolean";
  const wantsWhatsapp = typeof body.whatsappEnabled === "boolean";
  const wantsMetaInbox = typeof body.metaInboxEnabled === "boolean";
  const wantsWebsite = typeof body.websiteEnabled === "boolean";
  const wantsWebsiteStudio = typeof body.websiteStudioEnabled === "boolean";
  const wantsSocialPlanner = typeof body.socialPlannerEnabled === "boolean";
  const wantsCommunity = typeof body.communityEnabled === "boolean";
  const wantsIdx = typeof body.idxEnabled === "boolean";
  const wantsDirectMail = typeof body.directMailEnabled === "boolean";
  const wantsBroadcastsHidden =
    typeof body.broadcastsHiddenWhenDisabled === "boolean";
  const wantsWebsiteHidden =
    typeof body.websiteHiddenWhenDisabled === "boolean";
  const wantsSocialPlannerHidden =
    typeof body.socialPlannerHiddenWhenDisabled === "boolean";
  const wantsCommunityHidden =
    typeof body.communityHiddenWhenDisabled === "boolean";
  const wantsIdxHidden = typeof body.idxHiddenWhenDisabled === "boolean";
  if (
    !wantsEmail &&
    !wantsApi &&
    !wantsBroadcasts &&
    !wantsQuotes &&
    !wantsOutboundVoice &&
    !wantsWhatsapp &&
    !wantsMetaInbox &&
    !wantsWebsite &&
    !wantsWebsiteStudio &&
    !wantsSocialPlanner &&
    !wantsCommunity &&
    !wantsIdx &&
    !wantsDirectMail &&
    !wantsBroadcastsHidden &&
    !wantsWebsiteHidden &&
    !wantsSocialPlannerHidden &&
    !wantsCommunityHidden &&
    !wantsIdxHidden
  ) {
    return NextResponse.json(
      {
        error:
          "At least one of `emailDomainEnabled`, `apiAccessEnabled`, `broadcastsEnabled`, `quotesEnabled`, `outboundVoiceEnabled`, `whatsappEnabled`, `metaInboxEnabled`, `websiteEnabled`, `socialPlannerEnabled`, `communityEnabled`, `idxEnabled`, `directMailEnabled`, `broadcastsHiddenWhenDisabled`, `websiteHiddenWhenDisabled`, `socialPlannerHiddenWhenDisabled`, `communityHiddenWhenDisabled`, or `idxHiddenWhenDisabled` (boolean) is required.",
      },
      { status: 400 },
    );
  }

  // Meta features need app creds on the deployment. Refuse to ENABLE either
  // Meta gate when unconfigured (the UI grays these out; this guards the API).
  // Disabling is always allowed.
  if (
    (body.metaInboxEnabled === true || body.socialPlannerEnabled === true) &&
    !metaAppConfigured()
  ) {
    return NextResponse.json(
      {
        error:
          "Facebook/Instagram isn't configured on this deployment. Set META_APP_ID and META_APP_SECRET to enable the inbox or Social Planner.",
      },
      { status: 400 },
    );
  }

  // Direct Mail is pilot-gated: only allowlisted workspaces may be turned on
  // until the pilot verifies (lib/direct-mail/gate.ts). Disabling is always
  // allowed.
  if (body.directMailEnabled === true && !subAccountMayUseDirectMail(subAccountId)) {
    return NextResponse.json(
      {
        error:
          "Direct Mail is in a limited pilot. Only pilot workspaces can be turned on until the pilot is verified.",
      },
      { status: 403 },
    );
  }

  const db = getAdminDb();
  const subRef = db.doc(`subAccounts/${subAccountId}`);
  const subSnap = await subRef.get();
  if (!subSnap.exists) {
    return NextResponse.json(
      { error: "Sub-account not found" },
      { status: 404 },
    );
  }
  const sub = subSnap.data() ?? {};
  const existingCfg = sub.resendConfig as ResendConfig | null | undefined;

  // Needed to attach paid add-on items to the right subscription. Read once
  // here rather than inside the loop below, which would re-fetch per gate.
  const agencyId = typeof sub.agencyId === "string" ? sub.agencyId : null;
  const agency = agencyId
    ? ((await db.doc(`agencies/${agencyId}`).get()).data() as
        | AgencyDoc
        | undefined)
    : undefined;

  const updates: Record<string, unknown> = {
    updatedAt: FieldValue.serverTimestamp(),
  };
  let clearedDomain = false;

  if (wantsEmail) {
    if (body.emailDomainEnabled) {
      updates.emailDomainEnabledByAgency = true;
    } else {
      // Disable: best-effort tear down the live Resend domain so the
      // agency account doesn't keep paying for a slot the sub-account
      // can no longer use. Runtime `tenantFrom()` short-circuits on the
      // falsy gate even if this cleanup blips.
      if (existingCfg?.domainId) {
        await removeSendingDomain(existingCfg.domainId);
        clearedDomain = true;
      }
      updates.emailDomainEnabledByAgency = false;
      updates.resendConfig = null;
    }
  }

  if (wantsApi) {
    // No tear-down on disable — keys + subscriptions stay so a quick
    // re-enable doesn't force the sub-account to re-rotate every
    // integration. Auth middleware refuses requests while the gate is
    // off, so old keys are inert until re-enabled.
    updates.apiAccessEnabledByAgency = body.apiAccessEnabled;
  }

  if (wantsBroadcasts) {
    // No tear-down — historical broadcast docs + in-flight QStash
    // messages aren't touched. New `/api/broadcasts/email/send` calls
    // are 403'd while the gate is off; re-enabling restores normal
    // behaviour immediately. In-flight batches that were scheduled
    // BEFORE the gate flipped continue to drain (the step executor
    // doesn't re-check the gate per recipient; that would slow every
    // send for the 99% case). Operators can cancel by deleting the
    // broadcast doc if a mid-batch stop is needed.
    updates.broadcastsEnabledByAgency = body.broadcastsEnabled;
  }

  if (wantsQuotes) {
    // No tear-down — existing quotes, invoices and products are kept.
    updates.quotesEnabledByAgency = body.quotesEnabled;
  }

  if (wantsOutboundVoice) {
    // No tear-down — outbound reuses the same Vapi assistant + number as
    // inbound voice. Disabling just 403s the /api/comms/voice/call route;
    // re-enabling restores it instantly.
    updates.outboundVoiceEnabledByAgency = body.outboundVoiceEnabled;
  }

  if (wantsWhatsapp) {
    // No tear-down — WhatsApp reuses the sub-account's Twilio creds + sender
    // number (shared with SMS). Disabling 403s the channel-enable route and
    // makes the inbound WhatsApp webhook ignore this sub-account; re-enabling
    // restores it instantly without re-pasting any credentials.
    updates.whatsappEnabledByAgency = body.whatsappEnabled;
  }

  if (wantsMetaInbox) {
    // No tear-down — the preview Facebook Messenger + Instagram DM inbox channels
    // aren't provisioned yet (consumer slices land later). This is purely the
    // master switch: while off, nothing about the feature surfaces or runs.
    // Re-enabling once the channels ship will light them up instantly.
    updates.metaInboxEnabledByAgency = body.metaInboxEnabled;
  }

  if (wantsWebsite) {
    // No tear-down — the sub-account's website config + any already-published
    // gitpage site are left intact. Disabling just 403s the build route and
    // locks the Website sidebar entry; re-enabling restores it instantly.
    updates.websiteEnabledByAgency = body.websiteEnabled;
  }

  if (wantsWebsiteStudio) {
    // No tear-down — the agentSites/main doc + any published page are left
    // intact. Disabling 403s the /agent-site routes and locks the Website
    // Studio sidebar entry; re-enabling restores it instantly. This is the
    // paid-add-on switch — the agency owner flips it on per sub-account that
    // has paid for the Website Studio tier.
    updates.websiteStudioEnabledByAgency = body.websiteStudioEnabled;
  }

  if (wantsSocialPlanner) {
    // No tear-down — the Meta connection + any scheduled posts are left
    // intact. Disabling 403s the connect/create/publish routes and locks the
    // Social Planner sidebar entry; re-enabling restores it instantly.
    updates.socialPlannerEnabledByAgency = body.socialPlannerEnabled;
  }

  if (wantsCommunity) {
    // No tear-down — members, posts, and courses are preserved. Disabling
    // locks the Community sidebar entry AND makes every `/c/*` page + community
    // API 404/403 (the gate is enforced on the public surface too), so a
    // disabled sub-account's groups are unreachable. Re-enabling resumes
    // instantly.
    updates.communityEnabledByAgency = body.communityEnabled;
  }

  if (wantsDirectMail) {
    // No tear-down — the Lob connection, campaigns, ledger, and do-not-mail
    // list are preserved. While off, every Direct Mail route 403s.
    updates.directMailEnabledByAgency = body.directMailEnabled;
  }

  if (wantsIdx) {
    // No tear-down — idxConfig + already-synced idxListings are preserved.
    // Disabling 403s the Settings section, the sync job, and the public
    // /idx/* pages + inquire route, and locks the sidebar entry; re-enabling
    // restores everything instantly without re-pasting the access key.
    updates.idxEnabledByAgency = body.idxEnabled;
  }

  // "Hide instead of lock" overrides. Pure presentation flags — they don't
  // change any runtime enforcement (a disabled feature's routes 403 the same
  // way regardless); they only decide whether the sidebar shows a greyed
  // "Locked" entry or omits it entirely. Persisted independently of the gate
  // so the agency owner can pre-set "hide" before flipping the feature off.
  if (wantsBroadcastsHidden) {
    updates.broadcastsHiddenWhenDisabled = body.broadcastsHiddenWhenDisabled;
  }
  if (wantsWebsiteHidden) {
    updates.websiteHiddenWhenDisabled = body.websiteHiddenWhenDisabled;
  }
  if (wantsSocialPlannerHidden) {
    updates.socialPlannerHiddenWhenDisabled =
      body.socialPlannerHiddenWhenDisabled;
  }
  if (wantsCommunityHidden) {
    updates.communityHiddenWhenDisabled = body.communityHiddenWhenDisabled;
  }
  if (wantsIdxHidden) {
    updates.idxHiddenWhenDisabled = body.idxHiddenWhenDisabled;
  }

  // Three of these gates are paid add-ons, and this route used to flip them
  // with no Stripe call at all — so an agency owner enabling IDX here got the
  // feature and no line on the invoice, while the same gate flipped from
  // Settings → Add-ons billed correctly. Both paths now go through one
  // reconciler, so the two screens cannot drift again.
  //
  // Billing runs BEFORE the gate is written: if Stripe genuinely fails, the
  // feature stays off rather than being given away. Configuration states
  // (no price on this deployment, no subscription on the agency) are not
  // failures — they let the write proceed and are reported back, because a
  // silent unbilled enable is the bug this fixes.
  const billing: AddOnSyncResult[] = [];
  for (const [gateField, value] of Object.entries(updates)) {
    if (typeof value !== "boolean") continue;
    const addOnKey = addOnKeyForGateField(gateField);
    if (!addOnKey) continue;
    const currently =
      (sub as unknown as Record<string, unknown>)[gateField] === true;
    if (currently === value) continue;
    billing.push(
      await syncAddOnSubscriptionItem({
        agency,
        subAccountId,
        addOnKey,
        enabled: value,
      })
    );
  }

  await subRef.update(updates);

  return NextResponse.json({
    ok: true,
    ...(billing.length > 0
      ? {
          billing,
          // Named explicitly so a caller does not have to know which outcomes
          // mean "on but nobody is paying for it".
          unbilled: billing.filter(isUnbilled).map((r) => r.addOnKey),
        }
      : {}),
    ...(wantsEmail ? { emailDomainEnabled: body.emailDomainEnabled } : {}),
    ...(wantsApi ? { apiAccessEnabled: body.apiAccessEnabled } : {}),
    ...(wantsBroadcasts ? { broadcastsEnabled: body.broadcastsEnabled } : {}),
    ...(wantsQuotes ? { quotesEnabled: body.quotesEnabled } : {}),
    ...(wantsOutboundVoice
      ? { outboundVoiceEnabled: body.outboundVoiceEnabled }
      : {}),
    ...(wantsWhatsapp ? { whatsappEnabled: body.whatsappEnabled } : {}),
    ...(wantsMetaInbox ? { metaInboxEnabled: body.metaInboxEnabled } : {}),
    ...(wantsWebsite ? { websiteEnabled: body.websiteEnabled } : {}),
    ...(wantsWebsiteStudio
      ? { websiteStudioEnabled: body.websiteStudioEnabled }
      : {}),
    ...(wantsSocialPlanner
      ? { socialPlannerEnabled: body.socialPlannerEnabled }
      : {}),
    ...(wantsCommunity ? { communityEnabled: body.communityEnabled } : {}),
    ...(wantsIdx ? { idxEnabled: body.idxEnabled } : {}),
    ...(wantsBroadcastsHidden
      ? { broadcastsHiddenWhenDisabled: body.broadcastsHiddenWhenDisabled }
      : {}),
    ...(wantsWebsiteHidden
      ? { websiteHiddenWhenDisabled: body.websiteHiddenWhenDisabled }
      : {}),
    ...(wantsSocialPlannerHidden
      ? {
          socialPlannerHiddenWhenDisabled:
            body.socialPlannerHiddenWhenDisabled,
        }
      : {}),
    ...(wantsCommunityHidden
      ? { communityHiddenWhenDisabled: body.communityHiddenWhenDisabled }
      : {}),
    ...(wantsIdxHidden
      ? { idxHiddenWhenDisabled: body.idxHiddenWhenDisabled }
      : {}),
    ...(clearedDomain ? { clearedDomain: true } : {}),
  });
}
