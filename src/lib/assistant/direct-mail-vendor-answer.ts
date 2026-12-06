/**
 * Answers Direct Mail provider-role questions from fixed product facts.
 * These responsibilities must not be inferred by the model: Lob fulfills
 * pieces and bills directly, while the workspace owner confirms costs and
 * approves proofs inside AgentStack.
 */
export function directMailVendorRoleAnswer(question: string): string | null {
  const asksRoles =
    /\b(who|what|which|provider|role|responsibilit(?:y|ies)|handles?)\b/i.test(question) ||
    /\b(who|what)\s+(?:does|do)\b/i.test(question);
  if (!asksRoles || !/(?:\bLob\b|Direct Mail)/i.test(question)) return null;

  const directMail =
    "For Direct Mail, Lob renders, prints, and mails the pieces and bills your workspace directly through its own Lob account. AgentStack builds the campaign and shows Lob's rendered proof. Before submitting, you review the itemized estimate and confirm the total inside AgentStack; Lob does not confirm the estimate for you. You approve the proof inside AgentStack at step 5 of the campaign builder.";

  if (/\b(twilio|meta|stripe)\b/i.test(question)) {
    return [
      directMail,
      "Twilio provides the workspace's phone number and carrier messaging/calling service. AgentStack provides the workspace controls and inbox, routes messages through the connected Twilio service, and records conversation state.",
      "Meta provides Facebook and Instagram accounts and the APIs/webhooks that carry Page and Instagram messages. AgentStack provides the unified inbox and uses Meta's APIs to sync and send messages.",
      "Stripe provides hosted Checkout and payment processing and handles stored payment methods through its billing portal. AgentStack creates checkout and billing requests and updates subscription state from Stripe confirmations.",
    ].join("\n\n");
  }

  return directMail;
}
