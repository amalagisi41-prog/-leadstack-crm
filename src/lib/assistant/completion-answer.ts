// Zack's "what do I need for 100%" answer (Prompt 76A §1). Built only from
// the SAVED Blueprint and the server-computed checklist, in the same order the
// Blueprint meter and persona panel use (launchEssentialGaps).
import type { BusinessProfileContent } from "@/types/business-profile";
import { businessProfileCompleteness, launchEssentialGaps } from "@/lib/business-profile/compile";

export function asksForCompletion(question: string): boolean {
  return /what (?:do|did|am|are) (?:i|we) (?:still )?(?:need|missing)|what(?:'s| is| are) (?:still )?missing|how (?:do|can|would) i (?:get|reach|hit|finish)\b.*(?:100|complete|done|full)|\b100\s*%|\bhundred percent\b|\bfinish (?:my|the) (?:blueprint|profile|setup)\b/i.test(
    question,
  );
}

export interface OpenTask {
  step: string;
  label: string;
}

export function completionAnswer(
  savedProfile: Partial<BusinessProfileContent> | null,
  openTasks: OpenTask[],
): string {
  const profile = savedProfile as BusinessProfileContent | null;
  const gaps = profile ? launchEssentialGaps(profile) : ["Agent name", "Brokerage", "Phone or email", "Service areas", "Services", "Bio or price range", "Website", "Brokerage disclosure"];
  const pct = profile ? businessProfileCompleteness(profile) : 0;
  const lines: string[] = [];
  lines.push(`Your saved Business Blueprint is ${pct}% complete.`);
  if (gaps.length) {
    lines.push("", "Blueprint items still missing, in order:");
    gaps.forEach((g, i) => lines.push(`${i + 1}. ${g}`));
  } else {
    lines.push("", "Every Blueprint essential is filled in.");
  }
  if (openTasks.length) {
    lines.push("", "Open Get-started tasks:");
    openTasks.forEach((t) => lines.push(`- ${t.step}: ${t.label}`));
  } else {
    lines.push("", "No Get-started tasks are open.");
  }
  lines.push("", "Only saved changes count. Anything you've typed but not saved isn't in this answer.");
  return lines.join("\n");
}
