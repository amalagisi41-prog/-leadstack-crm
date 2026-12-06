export function getWorkspaceDisplayName(
  membershipName: string | null | undefined,
  canonicalName: string | null | undefined,
): string {
  return canonicalName?.trim() || membershipName?.trim() || "Untitled";
}
