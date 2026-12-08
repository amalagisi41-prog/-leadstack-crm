import { BRAND_VOICES, SERVICE_SPECIALTIES, type BusinessProfileContent } from "@/types/business-profile";
import { withoutTemplates } from "./templates";

/**
 * What Zack says when asked what he knows about the business (Prompt 70 B1):
 * the Business Blueprint, verbatim, cited as the source. Template values are
 * never repeated as facts. Returns null when the Blueprint has nothing real.
 */
export function blueprintRecall(raw: Partial<BusinessProfileContent> | null | undefined): string | null {
  if (!raw) return null;
  const p = withoutTemplates(raw);
  const v = (x: string | undefined) => (x ?? "").trim();
  const rows: Array<[string, string]> = [
    ["Business", v(p.businessLegalName)],
    ["Agent", [v(p.agentName), v(p.title)].filter(Boolean).join(", ")],
    ["Brokerage", v(p.brokerage)],
    ["Licensed in", v(p.licenseStates)],
    ["License number", v(p.licenseNumber)],
    ["Office", [v(p.officeStreet), v(p.officeCity), [v(p.officeState), v(p.officeZip)].filter(Boolean).join(" ")].filter(Boolean).join(", ")],
    ["Service areas", v(p.serviceAreas)],
    ["Services", (p.services ?? []).map((id) => SERVICE_SPECIALTIES.find((s) => s.id === id)?.label ?? id).join(", ")],
    ["Price ranges", v(p.priceRanges)],
    ["Specialties", v(p.specialties)],
    ["Brand voice", p.brandVoice ? BRAND_VOICES.find((b) => b.id === p.brandVoice)?.label ?? "" : ""],
    ["Phone", v(p.phone)],
    ["Email", v(p.email)],
    ["Website", v(p.website)],
  ];
  const real = rows.filter(([, value]) => value);
  if (!real.length) return null;
  return [
    "Here's what your **Business Blueprint** says about your business:",
    "",
    ...real.map(([k, value]) => `- **${k}:** ${value}`),
    "",
    "That's my source of truth for your business. You can change any of it in **Business Blueprint**.",
  ].join("\n");
}
