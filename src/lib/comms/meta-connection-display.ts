export type MetaConnectionDisplay = "hidden" | "not_configured" | "connect";

/**
 * Keep the Meta card visible when the deployment is missing its app setup so
 * users see why connecting is unavailable. Once configured, the agency's
 * workspace feature toggle remains the visibility gate.
 */
export function metaConnectionDisplay(
  featureEnabled: boolean,
  appConfigured: boolean | null,
): MetaConnectionDisplay {
  if (appConfigured === false) return "not_configured";
  if (featureEnabled) return "connect";
  return "hidden";
}
