import "server-only";

import { NextResponse } from "next/server";
import { requireSubAccountAdmin } from "@/lib/auth/require-tenancy";
import { getAdminDb } from "@/lib/firebase/admin";
import { aiIsConfigured, callAi } from "@/lib/comms/ai/openrouter";
import { compileBusinessProfilePrompt } from "@/lib/business-profile/compile";
import {
  EMPTY_BUSINESS_PROFILE,
  type BusinessProfileContent,
} from "@/types/business-profile";
import { recordAiUsage } from "@/lib/comms/ai/usage";
import { screenFairHousing } from "@/lib/assistant/fair-housing-screen";
import {
  AI_FAILURE_CODES,
  aiFailureMessage,
  aiFailureStatus,
  classifyAiError,
} from "@/lib/comms/ai/ai-failure";

const ALLOWED_FIELDS = new Set<keyof BusinessProfileContent>([
  "agentName",
  "title",
  "brokerage",
  "licenseStates",
  "licenseNumber",
  "phone",
  "email",
  "website",
  "languages",
  "clientExperience",
  "idealClientProfile",
  "clientPromise",
  "serviceAreas",
  "priceRanges",
  "specialties",
  "businessHours",
  "responsePreference",
  "handoffRules",
  "escalationRules",
  "qualificationRules",
  "brokerageDisclosure",
  "optOutLanguage",
  "bio",
  "vendors",
  "testimonials",
  "buyerProcess",
  "sellerProcess",
  "listingCopyStyle",
  "scripts",
]);

/** Prompt 76B §4: list-item drafts. Each is screened for fair-housing language. */
const ITEM_FIELDS: Record<string, string> = {
  objection: "a common objection a buyer or seller raises, phrased the way they would say it",
  objectionResponse: "the approved response to an objection: warm, truthful, no invented facts, no promises",
  faqQuestion: "a question the agent is often asked, phrased the way a client would ask it",
  faqAnswer: "the approved answer to a frequently asked question: accurate, concise, no invented prices or guarantees",
  documentLabel: "a short, plain label for a document the agent shares (for example, a checklist or guide name)",
};

/** Safe onboarding defaults: workflow guidance, never regulated identity facts. */
const INDUSTRY_RECOMMENDATIONS: Partial<Record<keyof BusinessProfileContent, string>> = {
  businessHours: "Mon–Sat, 9:00 AM–6:00 PM; Sunday by appointment",
  responsePreference: "Respond within one business hour; text first, then call",
  handoffRules:
    "Hand off when the lead is ready to make an offer or asks for legal or contract details",
  escalationRules:
    "Escalate when a hot lead requests a same-day showing or a lead is upset",
  qualificationRules:
    "Ask about budget, timeline, financing or pre-approval, property type, and motivation",
  optOutLanguage: "Reply STOP to opt out",
  buyerProcess:
    "Start with a discovery call to understand goals, budget, and timeline; set up a tailored search, then schedule showings and guide the buyer through offer, inspection, and closing.",
  sellerProcess:
    "Start with a property walkthrough and comparative market analysis; agree on a pricing and marketing plan, prepare the home, launch the listing, review offers, and coordinate closing.",
  listingCopyStyle:
    "Warm, specific, and truthful: lead with the strongest feature, name the neighborhood, use concrete details, and avoid clichés or unsupported claims.",
};

export async function POST(
  request: Request,
  ctx: { params: Promise<{ id: string }> }
) {
  const { id } = await ctx.params;
  const access = await requireSubAccountAdmin(request, id);
  if (access instanceof NextResponse) return access;

  const body = (await request.json().catch(() => null)) as {
    field?: unknown;
    label?: unknown;
    currentValue?: unknown;
  } | null;
  const field =
    typeof body?.field === "string"
      ? (body.field as keyof BusinessProfileContent)
      : null;
  const isItem = Boolean(field && field in ITEM_FIELDS);
  if (!field || (!ALLOWED_FIELDS.has(field) && !isItem))
    return NextResponse.json(
      { error: "That field cannot be drafted." },
      { status: 400 }
    );

  const snap = await getAdminDb()
    .doc(`subAccounts/${id}/businessProfile/main`)
    .get();
  const profile = {
    ...EMPTY_BUSINESS_PROFILE,
    ...(snap.data() ?? {}),
  } as BusinessProfileContent;
  // A blank field has no approved source to draft from. Do not send the rest
  // of the Blueprint (especially phone/email) to a model and let it turn the
  // gap into a request to contact the agent. The UI can show this guidance
  // without writing it into the Blueprint as stray text.
  const currentValue = String(body?.currentValue ?? "").trim();
  const recommendation = isItem ? undefined : INDUSTRY_RECOMMENDATIONS[field];
  if (!currentValue && !String(profile[field] ?? "").trim()) {
    if (!recommendation) {
      return NextResponse.json({
        value: null,
        message: `No approved ${String(body?.label ?? field).toLowerCase()} information is available in the Business Blueprint yet.`,
      });
    }
    // Industry-standard workflow fields are deterministic defaults. They
    // should remain available during an OpenRouter outage or while a rotated
    // key is propagating; requiring a model here made basic onboarding look
    // broken even though no AI call was needed.
    if (!aiIsConfigured()) {
      return NextResponse.json({ value: recommendation, recommended: true });
    }
  }
  if (!aiIsConfigured())
    return NextResponse.json(
      { error: "AI assist is not configured." },
      { status: 503 }
    );
  const blueprint = compileBusinessProfilePrompt(profile);
  const itemGuide = isItem ? ITEM_FIELDS[field] : null;
  const marketContext = [
    profile.serviceAreas && `Target service areas: ${profile.serviceAreas}`,
    profile.priceRanges && `Typical price range: ${profile.priceRanges}`,
    profile.specialties && `Specialties: ${profile.specialties}`,
    profile.bio && `Business background: ${profile.bio.slice(0, 1200)}`,
  ].filter(Boolean).join("\n");
  let completion: Awaited<ReturnType<typeof callAi>>;
  try {
    completion = await callAi({
      maxTokens: 350,
      temperature: 0.25,
      messages: [
        {
          role: "system",
          content:
            "You are Zack inside AgentStack. Draft one accurate Business Blueprint field using approved profile facts and, when requested, a practical industry-standard recommendation tailored to the target market. Never invent licenses, credentials, statistics, service areas, prices, testimonials, contact details, or compliance claims. Never claim to have researched or copied a specific competitor or top realtor. Never reveal phone numbers or email addresses and never tell the user to contact the agent. Return only the field value, with no label or markdown.",
        },
        {
          role: "user",
          content: `${itemGuide ? `Draft ${itemGuide}. Use only approved Blueprint facts; add no licence, disclosure, price, or guarantee that is not in the Blueprint.\n` : ""}Field: ${String(body?.label ?? field)}\nCurrent value: ${currentValue || "(blank — recommend a strong starting point)"}\n${recommendation ? `\nRecommendation seed: ${recommendation}\nTailor it to the target market below while staying practical and editable.` : ""}\n\nTarget-market context:\n${marketContext || "No target-market details are available yet."}\n\nApproved Business Blueprint:\n${recommendation ? "Use only the target-market context above for this recommendation." : blueprint || "No approved facts yet."}`,
        },
      ],
    });
  } catch (error) {
    // Same defect class as the Blueprint import: an unguarded callAi throw
    // becomes a 500 with an empty body, which the browser surfaces as a raw
    // JSON parse error rather than anything the operator can act on.
    const failure = classifyAiError(error);
    console.error(`business-profile assist failed (${failure})`, error);
    if (recommendation) {
      return NextResponse.json({ value: recommendation, recommended: true });
    }
    return NextResponse.json(
      { error: aiFailureMessage(failure), code: AI_FAILURE_CODES[failure] },
      { status: aiFailureStatus(failure) }
    );
  }
  void recordAiUsage({ subAccountId: id, feature: "field_assist", completion });
  const value = completion.text.trim().replace(/^['"]|['"]$/g, "");
  if (isItem) {
    // Same fair-housing screen as chat answers: a flagged draft is held, not
    // written into the field, and the operator is told which phrase tripped it.
    const hits = screenFairHousing(value).hits;
    if (hits.length) {
      return NextResponse.json({
        value: null,
        message: `Draft held: it used language the fair-housing screen flags (${hits.map((h) => `"${h.phrase}" (${h.cls})`).join(", ")}). Rewrite that part yourself before saving.`,
      });
    }
  }
  return NextResponse.json({ value });
}
