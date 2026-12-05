/**
 * Pure, client-safe helpers for reading what a stored Meta connection can do.
 * Kept OUT of `lib/comms/meta.ts` (which is `server-only` — Graph API calls)
 * so client components (settings card, Social Planner) can import them too.
 *
 * The single source of truth is `metaConfig.capabilities`, stamped at connect
 * time from the permissions Meta granted intersected with the agency gates.
 */

export interface MetaCapabilities {
  inbox: boolean;
  publish: boolean;
}

interface CapabilityCarrier {
  connected?: boolean;
  capabilities?: MetaCapabilities;
}

/**
 * Derive capabilities from the granted scope set, intersected with the gates
 * that were on. `inbox` needs `pages_messaging`; `publish` needs
 * `pages_manage_posts`. A gate being off forces its capability false.
 */
export function deriveMetaCapabilities(
  granted: Set<string>,
  gates: { inbox: boolean; publish: boolean },
): MetaCapabilities {
  return {
    inbox: gates.inbox && granted.has("pages_messaging"),
    publish: gates.publish && granted.has("pages_manage_posts"),
  };
}

/** True when the connection can use the inbox (legacy connections assumed yes). */
export function metaCanInbox(cfg: CapabilityCarrier | null | undefined): boolean {
  if (!cfg?.connected) return false;
  return cfg.capabilities ? cfg.capabilities.inbox : true;
}

/** True when the connection can publish (legacy connections must reconnect). */
export function metaCanPublish(
  cfg: CapabilityCarrier | null | undefined,
): boolean {
  return !!(cfg?.connected && cfg.capabilities?.publish);
}

/** Plain-language names for the Meta permissions AgentStack can request. */
export const META_PERMISSION_LABELS: Record<string, string> = {
  pages_show_list: "See your list of Facebook Pages",
  pages_read_engagement: "Read your Page's details",
  business_management: "Find Pages managed in Business Manager",
  instagram_basic: "See the Instagram account linked to your Page",
  pages_messaging: "Send and receive Messenger messages",
  pages_manage_metadata: "Receive new messages from your Page",
  instagram_manage_messages: "Send and receive Instagram DMs",
  pages_manage_posts: "Publish posts to your Page",
  instagram_content_publish: "Publish posts to Instagram",
};

export function metaPermissionLabel(scope: string): string {
  return META_PERMISSION_LABELS[scope] ?? scope;
}

/** Splits what we asked for into granted and declined, preserving order. */
export function splitRequestedScopes(
  requested: string[],
  granted: Set<string>,
): { grantedScopes: string[]; declinedScopes: string[] } {
  return {
    grantedScopes: requested.filter((s) => granted.has(s)),
    declinedScopes: requested.filter((s) => !granted.has(s)),
  };
}
