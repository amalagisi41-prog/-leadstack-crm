/**
 * Direct Mail setup guide: ONE source of truth for the Lob onboarding steps,
 * shared by Zack's guided walkthrough and the Settings checklist.
 *
 * Client-safe (no server imports). Status is derived from REAL workspace
 * state wherever it can be. The two steps nothing can verify — creating the
 * Lob account before a key exists, and adding a payment method in Lob — are
 * only ever "confirmed by you", recorded with who confirmed and when, and
 * labelled that way (never shown as verified).
 */

export type DmSetupStepId =
  | "account"
  | "payment"
  | "test_key"
  | "webhook"
  | "test_campaign"
  | "live_key";

export type DmStepStatus = "done" | "confirmed" | "failed" | "waiting" | "todo";

export interface DmAttestation {
  byUid: string;
  byEmail: string | null;
  at: string;
}

export interface DmConnectionError {
  field: "testApiKey" | "liveApiKey" | "testWebhookSecret" | "liveWebhookSecret";
  code: DmFailureCode;
  message: string;
  at: string;
}

export type DmFailureCode =
  | "key_has_spaces"
  | "key_is_publishable"
  | "key_wrong_environment"
  | "key_unrecognised"
  | "key_rejected"
  | "live_needs_payment"
  | "lob_unreachable"
  | "webhook_bad_signature"
  | "webhook_no_events"
  | "secret_invalid";

/** Everything the guide reads. All optional so legacy docs work. */
export interface DmSetupInput {
  connected?: boolean;
  testKeyLast4?: string | null;
  liveKeyLast4?: string | null;
  testWebhookSecretSet?: boolean;
  liveWebhookSecretSet?: boolean;
  webhookVerified?: boolean;
  senderSet?: boolean;
  attestations?: { account?: DmAttestation | null; payment?: DmAttestation | null };
  lastConnectionError?: DmConnectionError | null;
  lastWebhookProblem?: { code: "webhook_bad_signature"; at: string } | null;
  lastDebuggerEventAt?: string | null;
  /** A Test campaign that actually reached Lob (≥1 piece submitted). */
  testCampaignSentAt?: string | null;
  /** When the first Test campaign was submitted, for the "no events" check. */
  now?: number;
}

export interface DmStep {
  id: DmSetupStepId;
  title: string;
  status: DmStepStatus;
  /** One plain sentence on what the status is based on. */
  evidence: string;
  /** Exact clicks for this step. */
  howTo: string[];
  /** The specific fix when status is "failed". */
  fix: string | null;
  failureCode: DmFailureCode | null;
  link: { label: string; href: string; external: boolean };
}

export interface DmSetupProgress {
  steps: DmStep[];
  /** First step that isn't done/confirmed, or null when all are. */
  currentStepId: DmSetupStepId | null;
  /** True when any step is failed — the only time escalation is offered. */
  hasFailure: boolean;
  testReady: boolean;
}

export type DmConnectionState =
  | "not_connected"
  | "test"
  | "partial"
  | "connected"
  | "needs_attention";

/**
 * One plain-language connection state for the Connect card, setup checklist,
 * and Zack. The checklist is provider-backed; this summary only derives from
 * its computed steps and never treats an attestation as a verified key.
 */
export function directMailConnectionState(
  progress: DmSetupProgress,
): DmConnectionState {
  if (progress.hasFailure) return "needs_attention";
  const statusById = new Map(progress.steps.map((step) => [step.id, step.status]));
  const testKey = statusById.get("test_key") === "done";
  const liveKey = statusById.get("live_key") === "done";
  const webhook = statusById.get("webhook") === "done";
  if (liveKey && webhook) return "connected";
  if (testKey) return "test";
  if (progress.steps.some((step) => step.status === "done" || step.status === "confirmed")) {
    return "partial";
  }
  return "not_connected";
}

export const LOB_URLS = {
  signup: "https://dashboard.lob.com/register",
  apiKeys: "https://dashboard.lob.com/settings/api-keys",
  paymentMethods: "https://dashboard.lob.com/billing/payments",
  plans: "https://dashboard.lob.com/billing/editions",
  webhooks: "https://dashboard.lob.com/webhooks",
  eventLogs: "https://dashboard.lob.com/events",
} as const;

export const FAILURE_FIXES: Record<DmFailureCode, string> = {
  key_has_spaces:
    "The key had a space or line break inside it. In Lob → Settings → API Keys, click Copy next to the key, then paste it into the field without typing around it.",
  key_is_publishable:
    "That's a Publishable key. Use the key under \"Secret API Keys\" (the first section on Lob → Settings → API Keys), not \"Publishable API Keys\".",
  key_wrong_environment:
    "That key is for the other environment. Test keys start with test_ and go in the Test secret key field; Live keys start with live_ and go in the Live field.",
  key_unrecognised:
    "That doesn't look like a Lob secret key. On Lob → Settings → API Keys, under \"Secret API Keys\", click Copy next to the Test Environment key and paste it.",
  key_rejected:
    "Lob says the key isn't valid — it may have been regenerated. Copy the current key from Lob → Settings → API Keys and paste it again.",
  live_needs_payment:
    "Lob only lets Live keys send mail once a payment method is on file. Add one in Lob → Billing → Payment Methods, then save the Live key again.",
  lob_unreachable:
    "AgentStack couldn't reach Lob just now. Wait a minute and click Save again; nothing is wrong with your key.",
  webhook_bad_signature:
    "Lob is reaching your webhook URL, but the signing secret doesn't match. In Lob → Webhooks → Test, open the webhook, copy its signing secret, and paste it into \"Test webhook signing secret\" here. (A Live webhook's secret goes in the Live field.)",
  webhook_no_events:
    "A test piece reached Lob but no signed event came back. In Lob → Webhooks → Test (not Live, not Debugger), check the webhook's URL is exactly the one shown here and that the postcard and letter events are ticked.",
  secret_invalid:
    "That signing secret doesn't look right. Copy it from the webhook's page in Lob → Webhooks and paste it without spaces.",
};

const NO_EVENTS_AFTER_MS = 10 * 60 * 1000;

function attestationText(a: DmAttestation): string {
  const when = a.at ? new Date(a.at).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" }) : "earlier";
  return `Confirmed by ${a.byEmail ?? "an admin"} on ${when}. AgentStack can't check this in Lob.`;
}

export function computeDirectMailSetup(input: DmSetupInput, paths: { settings: string; newCampaign: string }): DmSetupProgress {
  const err = input.lastConnectionError ?? null;
  const att = input.attestations ?? {};
  const now = input.now ?? Date.now();
  const testKey = Boolean(input.connected && input.testKeyLast4);
  const liveKey = Boolean(input.liveKeyLast4);

  const steps: DmStep[] = [];

  // a. Account
  steps.push({
    id: "account",
    title: "Create your Lob account",
    status: testKey ? "done" : att.account ? "confirmed" : "todo",
    evidence: testKey
      ? "Verified: Lob accepted your Test key, so the account exists."
      : att.account
        ? attestationText(att.account)
        : "Not started.",
    howTo: [
      "Open Lob's sign-up page and create an account with your business email.",
      "It's your own Lob account. Lob bills you directly; AgentStack never adds a markup or bills you for mail.",
      "The free Developer plan is enough to start.",
    ],
    fix: null,
    failureCode: null,
    link: { label: "Open Lob sign-up", href: LOB_URLS.signup, external: true },
  });

  // b. Payment method (only Lob can see it, so it's confirmed-by-you)
  steps.push({
    id: "payment",
    title: "Add a payment method in Lob",
    status: att.payment ? "confirmed" : "todo",
    evidence: att.payment
      ? attestationText(att.payment)
      : "Not confirmed yet. Needed only before your first real (Live) send; Test sends are free.",
    howTo: [
      "In Lob, open Billing → Payment Methods and add a card or bank account.",
      "It lives in Lob, not AgentStack, because Lob prints, mails and bills each piece to your own account.",
      "Lob won't let Live keys send mail until a payment method is on file.",
    ],
    fix: null,
    failureCode: null,
    link: { label: "Open Lob Payment Methods", href: LOB_URLS.paymentMethods, external: true },
  });

  // c/d. Test key
  const testErr = err && err.field === "testApiKey" ? err : null;
  steps.push({
    id: "test_key",
    title: "Connect your Lob Test key",
    status: testErr ? "failed" : testKey ? "done" : "todo",
    evidence: testErr
      ? `Last attempt failed: ${testErr.message}`
      : testKey
        ? `Verified: Lob accepted the Test key ending ${input.testKeyLast4}.`
        : "No Test key saved yet.",
    howTo: [
      "In Lob, open Settings → API Keys.",
      "Under \"Secret API Keys\", click Copy next to \"Test Environment\" (it starts with test_).",
      "Paste it into \"Test secret key\" below and click Save. Never paste keys into chat.",
    ],
    fix: testErr ? FAILURE_FIXES[testErr.code] : null,
    failureCode: testErr?.code ?? null,
    link: { label: "Open Lob API Keys", href: LOB_URLS.apiKeys, external: true },
  });

  // e. Webhook
  const sigProblem = input.lastWebhookProblem?.code === "webhook_bad_signature" && !input.webhookVerified;
  const secretErr = err && (err.field === "testWebhookSecret" || err.field === "liveWebhookSecret") ? err : null;
  const sentAt = input.testCampaignSentAt ? Date.parse(input.testCampaignSentAt) : NaN;
  const noEvents =
    !input.webhookVerified &&
    Boolean(input.testWebhookSecretSet) &&
    Number.isFinite(sentAt) &&
    now - sentAt > NO_EVENTS_AFTER_MS;
  let webhookStatus: DmStepStatus = "todo";
  let webhookEvidence = "No webhook signing secret saved yet.";
  let webhookCode: DmFailureCode | null = null;
  if (input.webhookVerified) {
    webhookStatus = "done";
    webhookEvidence = "Verified: a delivery update from Lob arrived and matched your secret.";
  } else if (secretErr) {
    webhookStatus = "failed";
    webhookCode = secretErr.code;
    webhookEvidence = `Last attempt failed: ${secretErr.message}`;
  } else if (sigProblem) {
    webhookStatus = "failed";
    webhookCode = "webhook_bad_signature";
    webhookEvidence = "Lob reached your webhook URL, but the signature didn't match the saved secret.";
  } else if (noEvents) {
    webhookStatus = "failed";
    webhookCode = "webhook_no_events";
    webhookEvidence = "Your test piece reached Lob more than 10 minutes ago, but no delivery update from Lob has arrived.";
  } else if (input.testWebhookSecretSet) {
    webhookStatus = "waiting";
    webhookEvidence = input.lastDebuggerEventAt
      ? "Secret saved, and Lob's test tool reached your address. Its samples can't confirm your secret; the first real delivery update arrives when you send the test campaign."
      : "Secret saved. Waiting for the first delivery update from Lob, which arrives when you send the test campaign.";
  }
  steps.push({
    id: "webhook",
    title: "Add the webhook in Lob",
    status: webhookStatus,
    evidence: webhookEvidence,
    howTo: [
      "In Lob, open Webhooks, choose the Test tab, and click Create.",
      "Click Copy next to your AgentStack webhook address (below) and paste it into Lob's Webhook URL field.",
      "Tick the postcard and letter events listed below, then save in Lob.",
      "Open the webhook you just made, copy its signing secret, and paste it into \"Test webhook signing secret\" below. Save.",
    ],
    fix: webhookCode ? FAILURE_FIXES[webhookCode] : null,
    failureCode: webhookCode,
    link: { label: "Open Lob Webhooks", href: LOB_URLS.webhooks, external: true },
  });

  // f. Test campaign
  steps.push({
    id: "test_campaign",
    title: "Send a $0 test campaign",
    status: input.testCampaignSentAt ? "done" : "todo",
    evidence: input.testCampaignSentAt
      ? "Verified: a Test campaign reached Lob."
      : !input.senderSet
        ? "Add your return address below first."
        : "No test campaign sent yet.",
    howTo: [
      "Open Marketing → Direct Mail and click \"New mail campaign\".",
      "Pick a template, choose a contact with a full mailing address, and fill the property details.",
      "At the review step of the campaign builder, check the cost, choose Test send, tick the confirmation and click \"Send test to Lob\".",
      "Test mode never prints, mails or charges. Lob renders a real proof, and delivery tracking after \"Submitted\" can be simulated with test events.",
    ],
    fix: null,
    failureCode: null,
    link: { label: "Start a test campaign", href: paths.newCampaign, external: false },
  });

  // g. Live key
  const liveErr = err && err.field === "liveApiKey" ? err : null;
  steps.push({
    id: "live_key",
    title: "Connect your Lob Live key",
    status: liveErr ? "failed" : liveKey ? "done" : "todo",
    evidence: liveErr
      ? `Last attempt failed: ${liveErr.message}`
      : liveKey
        ? `Verified: Lob accepted the Live key ending ${input.liveKeyLast4}.`
        : "No Live key yet. Only needed for your first real send.",
    howTo: [
      "Make sure a payment method is on file in Lob first.",
      "In Lob → Settings → API Keys, under \"Secret API Keys\", copy the Live Environment key (starts with live_).",
      "Paste it into \"Live secret key\" below and click Save.",
      "Before any live send, render Lob's proof in the campaign and approve it; live sends stay locked until you do.",
    ],
    fix: liveErr ? FAILURE_FIXES[liveErr.code] : null,
    failureCode: liveErr?.code ?? null,
    link: { label: "Open Lob API Keys", href: LOB_URLS.apiKeys, external: true },
  });

  const current = steps.find((s) => s.status !== "done" && s.status !== "confirmed") ?? null;
  return {
    steps,
    currentStepId: current?.id ?? null,
    hasFailure: steps.some((s) => s.status === "failed"),
    testReady: testKey && Boolean(input.senderSet),
  };
}

// ---------------------------------------------------------------------------
// Key input checks (shared by the connection route and Zack's chat guard)
// ---------------------------------------------------------------------------

export type KeyCheck = { ok: true; key: string } | { ok: false; code: DmFailureCode; message: string };

/** Validates a pasted Lob secret key for the given field, naming the exact problem. */
export function checkKeyInput(env: "test" | "live", raw: string): KeyCheck {
  const trimmed = raw.trim();
  if (/\s/.test(trimmed)) return { ok: false, code: "key_has_spaces", message: "The key has a space or line break inside it." };
  if (/^(test|live)_pub_/i.test(trimmed)) {
    return { ok: false, code: "key_is_publishable", message: "That's a Publishable key, not a Secret key." };
  }
  const other = env === "test" ? "live" : "test";
  if (new RegExp(`^${other}_[A-Za-z0-9]{10,}$`).test(trimmed)) {
    return {
      ok: false,
      code: "key_wrong_environment",
      message: `That's a ${other === "live" ? "Live" : "Test"} key in the ${env === "test" ? "Test" : "Live"} field.`,
    };
  }
  if (!new RegExp(`^${env}_[A-Za-z0-9]{10,}$`).test(trimmed)) {
    return {
      ok: false,
      code: "key_unrecognised",
      message: `That doesn't look like a Lob ${env === "test" ? "Test" : "Live"} secret key (it should start with "${env}_").`,
    };
  }
  return { ok: true, key: trimmed };
}

/** Maps Lob's response to verifying a key onto a named failure. */
export function classifyLobKeyError(env: "test" | "live", status: number, message: string): { code: DmFailureCode; message: string } {
  if (status === 0) return { code: "lob_unreachable", message: "Couldn't reach Lob." };
  if (env === "live" && /payment|billing|credit card|us_verifications/i.test(message)) {
    return { code: "live_needs_payment", message: `Lob needs a payment method before this Live key can send mail (${message}).` };
  }
  return { code: "key_rejected", message: `Lob didn't accept the ${env} key: ${message}` };
}

// ---------------------------------------------------------------------------
// Keys in chat: never accepted
// ---------------------------------------------------------------------------

const KEY_PATTERN = /\b(?:test|live)_(?:pub_)?[A-Za-z0-9]{10,}\b|\bsk_(?:test|live)_[A-Za-z0-9]{10,}\b/g;
export const REDACTED_KEY = "[API key removed]";

export function containsApiKey(text: string): boolean {
  KEY_PATTERN.lastIndex = 0;
  return KEY_PATTERN.test(text) || text.includes(REDACTED_KEY);
}

export function redactApiKeys(text: string): string {
  return text.replace(KEY_PATTERN, REDACTED_KEY);
}

export function keyInChatRefusal(settingsPath: string): string {
  return [
    "I can't take API keys in chat, so I haven't read, saved or used that one, and I've removed it from our conversation.",
    "",
    `Paste it into the **Test secret key** field instead: Workspace Settings → Direct Mail, step 3 (${settingsPath}?tab=admin&setup=direct-mail&step=3#setup-direct-mail). That field checks the key with Lob and stores it securely; you'll only ever see the last 4 characters.`,
    "",
    "Reply here once you've clicked Save and I'll check the result.",
  ].join("\n");
}

// ---------------------------------------------------------------------------
// Zack context
// ---------------------------------------------------------------------------

const STATUS_WORD: Record<DmStepStatus, string> = {
  done: "DONE (verified)",
  confirmed: "DONE (confirmed by the user, not verifiable)",
  failed: "FAILED",
  waiting: "WAITING",
  todo: "NOT DONE",
};

export function directMailSetupContext(
  p: DmSetupProgress,
  extra: { webhookUrl: string; liveCheck?: string | null; settingsPath?: string },
): string {
  const lines = p.steps.map((s, idx) => {
    const parts = [`Step ${idx + 1} of ${p.steps.length} — "${s.title}": ${STATUS_WORD[s.status]}. ${s.evidence}`];
    if (s.id === p.currentStepId) {
      parts.push(`   CURRENT STEP. Exact steps: ${s.howTo.join(" ")}`);
      parts.push(`   Link: ${s.link.label} → ${s.link.href}`);
      if (extra.settingsPath) parts.push(`   Open this step in AgentStack: ${extra.settingsPath}?tab=admin&setup=direct-mail&step=${idx + 1}#setup-direct-mail`);
    }
    if (s.fix) parts.push(`   SPECIFIC FIX: ${s.fix}`);
    return parts.join("\n");
  });
  const doneList = p.steps.filter((s) => s.status === "done" || s.status === "confirmed").map((s) => s.title);
  const notDone = p.steps.filter((s) => s.status !== "done" && s.status !== "confirmed").map((s) => `${s.title} (${STATUS_WORD[s.status]})`);
  return `

--- DIRECT MAIL (LOB) SETUP: LIVE STATE (read just now) ---
CONNECT CARD STATE: ${directMailConnectionState(p)} (derived from the same checklist steps shown in Workspace Settings).
DONE: ${doneList.join("; ") || "nothing yet"}
NOT DONE: ${notDone.join("; ") || "nothing — setup complete"}
${lines.join("\n")}
Webhook address: shown masked in step 4 with a Copy button. Never print or spell out the webhook address.
${extra.liveCheck ? `Live check just run: ${extra.liveCheck}\n` : ""}Where things are in AgentStack: Workspace Settings (${extra.settingsPath ?? "the workspace Settings page"}), Admin tab, "Direct Mail" section. The Direct Mail card is a step list: each field is inside its step (Test key in step 3, webhook address and secret in step 4, return address in step 5, Live key in step 6). Link to a step as ${extra.settingsPath ?? ""}?tab=admin&setup=direct-mail&step=N#setup-direct-mail. Never mention a "Keys" section or show the webhook address itself. Call it "Workspace Settings → Direct Mail" — never "Connect & Set Up → Settings". Campaigns: Marketing → Direct Mail. About proofs, say exactly: "${PROOF_SENTENCE}" Never say the proof is approved in Lob or by Lob.
--- END DIRECT MAIL STATE ---

DIRECT MAIL WALKTHROUGH RULES (follow exactly when the user is setting up Direct Mail or asks about it):
- This state is live and wins over anything else, including what the user says. Never recite a generic script when it covers the question.
- Name the current step VERBATIM in this exact form, copied from the state above: "Step N of 6 — <title>" (e.g. "Step 1 of 6 — Create your Lob account"). Never paraphrase a step title ("the first step is to…"). Describe progress only with the DONE / NOT DONE lists above. Never summarise as a range ("steps 1 through 5") and never mark a step done that is in NOT DONE.
- Use only the clicks and labels given in "Exact steps"; don't invent button names.
- Guide ONE step at a time: the CURRENT STEP only, as short numbered clicks with its link, then end by asking them to reply when it's done. Do not describe later steps unless asked.
- Don't advance until the state shows the step done. For steps a and b, which AgentStack can't check, ask them to tick "I've done this" on the Direct Mail checklist in Settings.
- If the user says a step is done but the state above disagrees, say so plainly and quote what the state shows.
- Report results exactly as the state shows them: "connected" only when it says Verified; otherwise give the exact failure. Never guess.
- For a FAILED step, give its SPECIFIC FIX word for word. Only if they say the fix didn't work, point them to "Still stuck? Contact support" on the checklist, which sends support this setup state.
- NEVER accept an API key or signing secret in chat. Keys go only in the Settings fields.
- Test mode: never prints, mails or charges. Lob renders a real proof in Test. Tracking after "Submitted" is simulated with test events.
- Live sends: need the Live key, a payment method in Lob, and an approved Lob proof of the exact design. Live stays locked until the proof is approved.
- Plan: tell them to pick the plan in Settings → Direct Mail that matches Lob → Billing → Plans & Usage. AgentStack can't read their Lob plan.`;
}

export function asksAboutDirectMail(question: string, currentPath: string): boolean {
  return /direct[- ]?mail|\blob\b|postcard|letter|mailer|webhook|test key|live key|api key/i.test(question) ||
    /\/marketing\/direct-mail|settings#direct-mail/.test(currentPath);
}

export function asksToVerify(question: string): boolean {
  return /\b(verify|check|test|is it|am i|did it|connected|working|done)\b/i.test(question);
}

// ---------------------------------------------------------------------------
// When the user's claim and the real state disagree, the state wins — said
// deterministically, not left to the model.
// ---------------------------------------------------------------------------

const CLAIM_VERB = /\b(added|connected|pasted|saved|put in|entered|done|finished|set up|created|sent|verified|already)\b/i;
const CLAIM_LABEL: Record<DmSetupStepId, string> = {
  account: "Lob account",
  payment: "Lob payment method",
  test_key: "Lob Test key",
  webhook: "Lob webhook",
  test_campaign: "test campaign",
  live_key: "Lob Live key",
};
const CLAIM_TOPICS: Array<[DmSetupStepId, RegExp]> = [
  ["live_key", /\blive (?:secret )?key\b/i],
  ["test_key", /\btest (?:secret )?key\b/i],
  ["payment", /\b(payment|card|billing)\b/i],
  ["webhook", /\bwebhook\b/i],
  ["test_campaign", /\btest (?:campaign|send|postcard|mail)\b/i],
  ["account", /\blob account\b|\bsigned up\b|\bcreated (?:my|an|the) account\b/i],
];

/** One plain sentence per claimed step the real state doesn't show as done. */
export function claimConflicts(question: string, p: DmSetupProgress): string[] {
  // A claim is first-person and in the past ("I already added…", "I've set up…"),
  // not a how-to question ("how do I add…").
  if (!CLAIM_VERB.test(question)) return [];
  if (!/\b(i|i've|ive|i'm|we|we've|already|just)\b/i.test(question)) return [];
  if (/^\s*(how|where|what|can|should|do|does)\b/i.test(question) && !/\balready\b/i.test(question)) return [];
  const out: string[] = [];
  for (const [id, re] of CLAIM_TOPICS) {
    if (!re.test(question)) continue;
    const step = p.steps.find((s) => s.id === id);
    if (!step || step.status === "done" || step.status === "confirmed") continue;
    out.push(`You mentioned your ${CLAIM_LABEL[id]} is done, but AgentStack shows: ${step.evidence}`);
  }
  return out;
}

/**
 * Final pass on a Direct Mail answer, applied in code rather than trusted to
 * the model: opens with each state correction exactly once (removing any
 * copy the model repeated), and rewrites menu paths that don't exist.
 */
/** The only correct description of where a proof is approved. */
export const PROOF_SENTENCE =
  "At step 5 of the campaign builder, approve the rendered proof inside AgentStack. Lob renders it; approval happens here.";

/** A sentence that places proof approval in Lob (it happens in AgentStack). */
const PROOF_IN_LOB =
  /[^.!?\n]*\b(?:approv\w*[^.!?\n]*\b(?:in|by|on|inside) Lob\b|Lob\b[^.!?\n]*\bapprov\w*)[^.!?\n]*[.!?]?/gi;

export function finishDirectMailAnswer(conflicts: string[], answer: string): string {
  let body = answer
    .replace(/\bConnect\s*&\s*Set\s*Up\s*(?:→|->|>)\s*Settings\b/gi, "Workspace Settings → Direct Mail")
    .replace(/\bSettings\s*(?:→|->|>)\s*Direct Mail\b/g, "Workspace Settings → Direct Mail")
    .replace(/\bWorkspace Workspace Settings\b/g, "Workspace Settings");
  for (const c of conflicts) body = body.split(c).join("");
  let proofFixed = false;
  body = body
    .split("\n")
    .map((line) => {
      if (!/proof/i.test(line) || !line.match(PROOF_IN_LOB)?.some((m) => /proof|approv/i.test(m))) return line;
      if (!/approv\w*[^\n]*\bLob\b|\bLob\b[^\n]*approv/i.test(line)) return line;
      if (proofFixed) return null;
      proofFixed = true;
      return PROOF_SENTENCE;
    })
    .filter((l): l is string => l !== null)
    .join("\n");
  body = body.replace(/^\s*The state wins\.?\s*/i, "").replace(/\n{3,}/g, "\n\n").trim();
  return conflicts.length ? `${conflicts.join("\n\n")}\n\n${body}` : body;
}

const DM_VERIFICATION: Record<DmSetupStepId, string> = {
  account: "Completes when Lob accepts your Test key. Before that, Lob can't be checked, so you can tick \"I've done this\".",
  payment: "Lob doesn't let AgentStack see your billing, so this completes only when you confirm it.",
  test_key: "Checked with Lob the moment you save the key.",
  webhook: "Completes when the first delivery update from Lob arrives.",
  test_campaign: "Completes when a Test campaign reaches Lob.",
  live_key: "Checked with Lob the moment you save the key.",
};

const DM_ESTIMATE: Partial<Record<DmSetupStepId, string>> = {
  account: "About 3 minutes",
  payment: "About 2 minutes",
  test_key: "About 1 minute",
  webhook: "About 3 minutes",
  test_campaign: "About 5 minutes",
  live_key: "About 1 minute",
};

/** The Lob checklist in the shared Guided Setup shape (content unchanged). */
export function directMailGuidedSetup(p: DmSetupProgress): import("@/lib/guided-setup/types").GuidedSetup {
  return {
    key: "direct-mail",
    name: "Direct Mail (Lob)",
    steps: p.steps.map((s) => ({
      id: s.id,
      title: s.title,
      status: s.status,
      evidence: s.evidence,
      howTo: s.howTo,
      estimate: DM_ESTIMATE[s.id],
      verification: DM_VERIFICATION[s.id],
      fix: s.fix,
      waiting:
        s.status === "waiting"
          ? {
              on: "the first delivery update from Lob",
              whoseMove: "Yours, then Lob's: Lob sends the event after your first Test campaign (step 5) reaches it. If you've already sent one, nothing is needed from you.",
              typical: "A few minutes after the Test campaign is submitted",
              whenClear: "This step turns done on its own and the next step opens.",
            }
          : null,
      link: s.link,
    })),
  };
}
