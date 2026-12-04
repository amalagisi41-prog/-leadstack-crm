import { checkFairHousing } from "@/lib/workflows/guardrails";
import { renderPreview, visibleText, type MailMergeVars, type MailTemplate } from "./templates";

/**
 * Fair Housing copy screen — the same blocklist used for listing marketing
 * copy (`checkFairHousing`). Screens the template copy plus every
 * operator-entered field. A hit blocks submission and names the phrases so
 * the operator can rewrite; nothing is silently sent or silently changed.
 */
export function screenMailCopy(
  t: MailTemplate,
  vars: Partial<MailMergeVars>,
): { blocked: boolean; matchedPhrases: string[] } {
  const parts = [t.front, t.back, t.file]
    .filter((h): h is string => Boolean(h))
    .map((h) => visibleText(renderPreview(h, vars)));
  return checkFairHousing(parts.join(" \n "));
}
