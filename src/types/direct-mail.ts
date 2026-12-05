import type { DmAttestation, DmConnectionError } from "@/lib/direct-mail/setup-guide";
import type { FieldValue, Timestamp } from "firebase/firestore";

/**
 * Direct Mail add-on — fulfilled by Lob on the WORKSPACE'S OWN Lob account.
 *
 * Account model (operator decision, Dec 3 2026): every workspace connects its
 * own Lob account (bring-your-own, Lob Service-Specific Terms §5.1 pattern).
 * AgentStack never sends customer mail through a platform Lob account, never
 * resells Lob, and never passes Lob charges through its own billing — Lob
 * bills the workspace directly. See PRODUCT.md "Direct Mail".
 */

/** Lob's two key environments. Test keys never print, mail, or charge. */
export type LobEnvironment = "test" | "live";

/** The Lob Print & Mail edition the workspace's own Lob account is on. */
export type LobTier = "developer" | "startup" | "growth" | "enterprise";

export type MailFormat = "postcard_4x6" | "letter_bw";

export type MailTemplateKey =
  | "just_sold_postcard"
  | "seller_farm_postcard"
  | "seller_letter_general"
  | "seller_letter_estate";

/** Structured US mailing address (Lob's inline `to`/`from` shape). */
export interface MailAddress {
  name: string;
  company?: string;
  line1: string;
  line2?: string;
  city: string;
  state: string;
  zip: string;
}

/**
 * PUBLIC half of the workspace's Lob connection, stored on
 * `SubAccountDoc.directMailConfig`. Keys and the webhook secret live in
 * `subAccounts/{id}/secrets/lob` (no client access, ever).
 */
export interface DirectMailConfig {
  /** True once a Test key has been saved and verified against Lob. */
  connected: boolean;
  testKeyLast4: string | null;
  liveKeyLast4: string | null;
  /** Set when the operator saves the signing secret of the webhook they
   *  created in Lob's dashboard (Lob has no API to create webhooks). */
  testWebhookSecretSet: boolean;
  liveWebhookSecretSet: boolean;
  /** Stamped when the first signature-verified Lob event arrives. */
  webhookVerifiedAt: Timestamp | FieldValue | null;
  tier: LobTier;
  /** The workspace's own sender identity + return address for every piece. */
  sender: MailAddress | null;
  connectedAt: Timestamp | FieldValue | null;
  updatedAt: Timestamp | FieldValue | null;
  /** Setup steps AgentStack can't verify in Lob, confirmed by a person. */
  setupAttestations?: { account?: DmAttestation | null; payment?: DmAttestation | null };
  /** The most recent failed connection attempt, with its named cause. Cleared
   *  for a field when that field next saves successfully. */
  lastConnectionError?: DmConnectionError | null;
  /** A webhook call reached us but its signature didn't match. */
  lastWebhookProblem?: { code: "webhook_bad_signature"; at: string } | null;
  /** Lob's dashboard Debugger reached the URL (proves the URL, not the secret). */
  lastDebuggerEventAt?: string | null;
}

/** Server-only secrets doc at `subAccounts/{id}/secrets/lob`. */
export interface LobSecrets {
  testApiKey: string | null;
  liveApiKey: string | null;
  testWebhookSecret: string | null;
  liveWebhookSecret: string | null;
}

// ---------------------------------------------------------------------------
// Rate card — operator-maintained from Lob's public pricing page. Lob has no
// pricing API. Stored at `system/directMailRateCard`, edited by the agency
// owner without a deploy. App code, copy, and tests never hard-code a price.
// ---------------------------------------------------------------------------

export interface TierRates {
  /** USD per piece by format, as published by Lob for this tier. */
  perPiece: Partial<Record<MailFormat, number>>;
  /** Monthly mailing cap for this tier (null = none published). */
  monthlyMailingCap: number | null;
  /** Annual mailing cap for this tier (null = none published). */
  annualMailingCap: number | null;
  /** US address verifications included per month. */
  avIncludedPerMonth: number;
  /** USD per verification past the included allowance. */
  avOveragePerRequest: number;
  /** Lob platform subscription, USD per month (informational). */
  monthlySubscription: number | null;
}

export interface DirectMailRateCard {
  /** Where the operator copied these from, e.g. Lob's pricing URL. */
  source: string;
  /** The date on Lob's pricing page the figures were read from (YYYY-MM-DD). */
  effectiveDate: string;
  tiers: Partial<Record<LobTier, TierRates>>;
  /** Whether Lob adds sales tax to mail pieces. Lob stopped doing so on
   *  Oct 1 2026; kept as data so a future change is a config edit. */
  salesTaxOnPieces: boolean;
  updatedAt?: Timestamp | FieldValue | null;
  updatedByUid?: string | null;
}

// ---------------------------------------------------------------------------
// Campaigns + pieces (the per-workspace ledger)
// ---------------------------------------------------------------------------

export type MailCampaignStatus =
  | "draft"
  | "submitting"
  | "submitted"
  | "partially_failed"
  | "failed";

/** Customer-facing piece timeline. NO "mailed" state: below Lob Enterprise
 *  there is no Mailed event, and we never show a state Lob did not report. */
export type MailPieceStatus =
  | "queued" // ours: accepted by AgentStack, not yet sent to Lob
  | "submitted" // Lob accepted the create call (postcard.created / letter.created)
  | "rendered" // Lob rendered the PDF proof
  | "in_transit" // USPS scan: In Transit / In Local Area / Processed for Delivery
  | "delivered"
  | "returned" // Returned to Sender / Re-Routed
  | "failed" // Lob rejected the create call, or reported a failure event
  | "cancelled"
  | "skipped"; // excluded before sending (suppressed, bad address, opted out)

export interface MailPropertyFields {
  address: string;
  soldPrice: string;
  photoUrl: string;
  listingId: string | null;
}

export interface MailCostLine {
  label: string;
  quantity: number;
  unitPrice: number | null;
  amount: number;
  note?: string;
}

export interface MailCostEstimate {
  lines: MailCostLine[];
  total: number;
  /** The rate-card values the estimate used, shown on the review step. */
  rateCardEffectiveDate: string;
  rateCardSource: string;
  tier: LobTier;
  /** Rates snapshotted at estimate time; the ledger applies these exact
   *  figures at submission so a mid-send rate-card edit can't skew it. */
  pieceRate: number;
  avIncludedPerMonth: number;
  avOveragePerRequest: number;
}

export interface MailProof {
  /** Lob id of the Test-environment proof piece. */
  lobId: string;
  /** Design fingerprint the proof was rendered from. */
  fingerprint: string;
  status: "rendering" | "ready" | "failed";
  /** Rendered page images: [front, back] for postcards, [page 1] for letters. */
  pageImages: string[];
  pdfUrl: string | null;
  error: string | null;
  createdAt: string;
  renderedAt: string | null;
}

export interface MailProofApproval {
  fingerprint: string;
  lobProofId: string;
  approvedByUid: string;
  approvedByEmail: string | null;
  approvedAt: string;
}

export interface MailCampaignDoc {
  id: string;
  agencyId: string;
  subAccountId: string;
  createdByUid: string;
  /** Human code, also the attribution key: `DM-YYYY-NNNN`. */
  code: string;
  name: string;
  templateKey: MailTemplateKey;
  format: MailFormat;
  audience: { kind: "all" | "tag" | "contacts"; tag?: string; contactIds?: string[] };
  property: MailPropertyFields | null;
  offerLine: string;
  /** Where the QR sends people (the workspace's own landing page). */
  landingUrl: string;
  status: MailCampaignStatus;
  environment: LobEnvironment | null;
  estimate: MailCostEstimate | null;
  /** The total the customer explicitly confirmed (USD). */
  confirmedTotal: number | null;
  confirmedAt: Timestamp | FieldValue | null;
  confirmedByUid: string | null;
  /** Live sends during the pilot also need the operator's approval of this
   *  exact total (recorded by the agency owner). */
  operatorApprovedTotal: number | null;
  /** Lob's rendered proof of this design, made with the workspace's Test
   *  key (never printed, mailed, or charged). Absent until requested. */
  proof?: MailProof | null;
  /** The user's approval of a specific rendered proof. A Live send is only
   *  allowed when this matches the campaign's CURRENT design fingerprint. */
  proofApproval?: MailProofApproval | null;
  /** Sum of rate-card prices recorded per submitted piece (the ledger). */
  ledgerTotal: number;
  /** ledgerTotal − confirmedTotal, surfaced, never silently absorbed. */
  variance: number | null;
  totals: {
    audience: number;
    queued: number;
    submitted: number;
    skipped: number;
    failed: number;
    delivered: number;
    returned: number;
    scans: number;
  };
  submittedAt: Timestamp | FieldValue | null;
  createdAt: Timestamp | FieldValue;
  updatedAt: Timestamp | FieldValue;
}

export interface MailPieceEvent {
  status: MailPieceStatus;
  lobEventType: string | null;
  at: string; // ISO
  mock?: boolean;
  detail?: string;
}

export interface MailPieceDoc {
  contactId: string;
  subAccountId: string;
  campaignId: string;
  recipientName: string;
  to: MailAddress | null;
  status: MailPieceStatus;
  skippedReason: string | null;
  lobId: string | null;
  lobEnvironment: LobEnvironment | null;
  /** Rate-card price applied at submission. Lob's API does not return a
   *  per-piece charge, so this is reconciled against the workspace's own
   *  Lob invoice. */
  ledgerPrice: number | null;
  qrToken: string;
  scans: number;
  events: MailPieceEvent[];
  error: string | null;
  /** True when the piece never reached our queue (so never reached Lob) and
   *  can be safely retried. Cleared when it is re-queued. */
  queueFailed?: boolean;
  updatedAt: Timestamp | FieldValue;
}
