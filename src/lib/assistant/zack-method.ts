import { METHOD_STEPS } from "@/lib/onboarding/method";

/** The Method as the Setup hub shows it, generated from the same source. */
export function zackMethodGuide(): string {
  return [
    `- The six steps are ${METHOD_STEPS.map((s) => s.name).join(", ")}. Setup (Connect & Set Up → Setup) lists each with its tasks and real status.`,
    ...METHOD_STEPS.map((s) => `- ${s.name}: ${s.tasks.map((t) => t.label).join("; ")}.`),
    "- There is no step called Digital Foundation, Website & Compliance, Lead Capture & Growth, or Clients & Communication. Never use those names.",
  ].join("\n");
}
