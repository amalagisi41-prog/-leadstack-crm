import { metaCanInbox } from "./meta-capabilities";

/**
 * One answer to "where does this workspace stand with Facebook & Instagram?"
 * Read by the Connect card, the guided setup flows, the setup checklist and
 * Zack, so they can never disagree. Inputs are the agency feature gate on the
 * workspace doc itself (no second flag) and the deployment's app setup.
 */
export type MetaSetupState =
  | "not_configured" // the agency hasn't finished the app setup for the deployment
  | "feature_off" // app ready; the agency owner hasn't turned it on for this workspace
  | "connect" // turned on; no Page connected yet
  | "needs_attention" // connected, but the connection expired or lost inbox permission
  | "connected";

/** Where the agency owner turns the feature on — named identically everywhere. */
export const META_GATE_LOCATION = "Agency → Sub-accounts → Features & access";
export const META_GATE_TOGGLE = "Facebook + Instagram inbox";

/** Deep link that opens Features & access for this workspace (agency owner only). */
export function metaGateHref(subAccountId: string): string {
  return `/agency/sub-accounts?manage=${encodeURIComponent(subAccountId)}`;
}

export function metaFeatureOffCopy(isAgencyOwner: boolean): string {
  return isAgencyOwner
    ? `Turn on “${META_GATE_TOGGLE}” for this workspace in ${META_GATE_LOCATION}. Then come back here to connect your Facebook Page.`
    : `Your agency owner can turn this on for your workspace in ${META_GATE_LOCATION}. Once it's on, you can connect your Facebook Page here.`;
}

export interface MetaStateInput {
  metaInboxEnabledByAgency?: boolean;
  socialPlannerEnabledByAgency?: boolean;
  metaConfig?: (NonNullable<Parameters<typeof metaCanInbox>[0]> & { connected?: boolean; needsReconnect?: boolean }) | null;
}

export function metaGateOn(sub: MetaStateInput): boolean {
  return sub.metaInboxEnabledByAgency === true || sub.socialPlannerEnabledByAgency === true;
}

export function metaSetupState(sub: MetaStateInput, appConfigured: boolean | null): MetaSetupState {
  if (appConfigured === false) return "not_configured";
  if (!metaGateOn(sub)) return "feature_off";
  const cfg = sub.metaConfig ?? null;
  if (cfg?.connected && (cfg.needsReconnect || !metaCanInbox(cfg))) return "needs_attention";
  if (metaCanInbox(cfg)) return "connected";
  return "connect";
}
