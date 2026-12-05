"use client";

import { use, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertTriangle, ArrowLeft, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/hooks/use-auth";
import { useSubAccount } from "@/context/sub-account-context";
import { dmFetch, usd } from "@/components/direct-mail/dm-api";
import { ProofPanel, ProofPlaceholder, type ProofState } from "@/components/direct-mail/proof-panel";
import { MAIL_TEMPLATES, MAIL_TEMPLATE_KEYS, renderPreview, type MailMergeVars } from "@/lib/direct-mail/templates";
import { STATUS_LABELS } from "@/lib/direct-mail/status";
import { subscribeToIdxListings } from "@/lib/firestore/idx-listings";
import type { IdxListingDoc } from "@/types/idx";
import type {
  LobEnvironment,
  MailCampaignDoc,
  MailCostEstimate,
  MailPieceDoc,
  MailTemplateKey,
} from "@/types/direct-mail";

type Campaign = Omit<MailCampaignDoc, "createdAt" | "updatedAt" | "confirmedAt" | "submittedAt"> & {
  createdAt: string | null;
  submittedAt: string | null;
};
type Piece = Omit<MailPieceDoc, "qrToken" | "updatedAt">;

interface Review {
  sendable: number;
  skipped: Array<{ contactId: string; name: string; reason: string }>;
  truncated: boolean;
  estimate: MailCostEstimate | null;
  estimateError: string | null;
  cap: { level: "ok" | "warn" | "block"; message: string | null };
  usage: { sentThisMonth: number; sentThisYear: number; verificationsThisMonth: number };
  fairHousing: { blocked: boolean; matchedPhrases: string[] };
  blockers: string[];
}

interface Detail {
  campaign: Campaign;
  pieces: Piece[];
  responses: Array<{ contactId: string; name: string; source: string }>;
  previewVars: MailMergeVars;
}

export default function DirectMailCampaignPage({ params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = use(params);
  const { subAccountId, saPath } = useSubAccount();
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setDetail(await dmFetch<Detail>(`/api/sub-accounts/${subAccountId}/direct-mail/campaigns/${campaignId}`));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load this campaign.");
    }
  }, [subAccountId, campaignId]);

  useEffect(() => {
    void load();
  }, [load]);

  // While pieces are in flight, refresh so webhook updates appear.
  useEffect(() => {
    if (!detail || detail.campaign.status === "draft") return;
    const t = setInterval(() => void load(), 15000);
    return () => clearInterval(t);
  }, [detail, load]);

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-6">
      <Link href={saPath("/marketing/direct-mail")} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:underline">
        <ArrowLeft className="h-4 w-4" /> Direct Mail
      </Link>
      {error && <p className="text-sm text-destructive">{error}</p>}
      {!detail && !error && <p className="text-sm text-muted-foreground">Loading…</p>}
      {detail &&
        (detail.campaign.status === "draft" ? (
          <Builder detail={detail} reload={load} />
        ) : (
          <CampaignStatus detail={detail} reload={load} />
        ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Builder (draft): audience → template → personalize → preview → review/confirm
// ---------------------------------------------------------------------------

function Builder({ detail, reload }: { detail: Detail; reload: () => Promise<void> }) {
  const router = useRouter();
  const { agencyRole } = useAuth();
  const { subAccountId, subAccount, saPath, isAdmin } = useSubAccount();
  const c = detail.campaign;
  const [proofState, setProofState] = useState<ProofState | null>(null);
  // Bumped on every save so the proof gate re-checks the saved design.
  const [savedVersion, setSavedVersion] = useState(0);
  const base = `/api/sub-accounts/${subAccountId}/direct-mail/campaigns/${c.id}`;
  const [name, setName] = useState(c.name);
  const [audienceKind, setAudienceKind] = useState<"all" | "tag">(c.audience.kind === "tag" ? "tag" : "all");
  const [tag, setTag] = useState(c.audience.tag ?? "");
  const [templateKey, setTemplateKey] = useState<MailTemplateKey>(c.templateKey);
  const [property, setProperty] = useState({
    address: c.property?.address ?? "",
    soldPrice: c.property?.soldPrice ?? "",
    photoUrl: c.property?.photoUrl ?? "",
    listingId: c.property?.listingId ?? null,
  });
  const [offerLine, setOfferLine] = useState(c.offerLine);
  const [landingUrl, setLandingUrl] = useState(c.landingUrl);
  const [listings, setListings] = useState<IdxListingDoc[]>([]);
  const [review, setReview] = useState<Review | null>(null);
  const [env, setEnv] = useState<LobEnvironment>("test");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [approvedTotal, setApprovedTotal] = useState<number | null>(c.operatorApprovedTotal);
  const template = MAIL_TEMPLATES[templateKey];
  const isOwner = agencyRole === "owner";
  const liveKey = Boolean(subAccount?.directMailConfig?.liveKeyLast4);

  useEffect(() => subscribeToIdxListings(subAccountId, (rows: IdxListingDoc[]) => setListings(rows.filter((l) => l.status === "sold"))), [subAccountId]);

  const vars: MailMergeVars = useMemo(
    () => ({
      ...detail.previewVars,
      property_address: property.address,
      sold_price: property.soldPrice,
      photo_url: property.photoUrl,
      offer_line: offerLine,
    }),
    [detail.previewVars, property, offerLine],
  );

  const payload = () => ({
    name,
    templateKey,
    audience: audienceKind === "tag" ? { kind: "tag", tag } : { kind: "all" },
    property: template.format === "postcard_4x6" || property.address ? property : null,
    offerLine,
    landingUrl,
  });

  async function save(quiet = false) {
    setBusy("save");
    try {
      await dmFetch(base, { method: "PATCH", body: payload() });
      setSavedVersion((v) => v + 1);
      setReview(null);
      setConfirmed(false);
      setApprovedTotal(null);
      if (!quiet) toast.success("Draft saved.");
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save.");
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function runReview() {
    if (!(await save(true))) return;
    setBusy("review");
    try {
      const r = await dmFetch<{ review: Review }>(`${base}/review`, { method: "POST" });
      setReview(r.review);
      setConfirmed(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not review.");
    } finally {
      setBusy(null);
    }
  }

  const proofApproved = proofState?.gate.approved === true;
  const chargedTotal = review?.estimate ? (env === "live" ? review.estimate.total : 0) : null;
  const needsPilotApproval = env === "live" && (approvedTotal === null || chargedTotal === null || Math.round(approvedTotal * 100) !== Math.round(chargedTotal * 100));

  async function approve() {
    if (!review?.estimate) return;
    setBusy("approve");
    try {
      await dmFetch(`${base}/approve`, { method: "POST", body: { total: review.estimate.total } });
      setApprovedTotal(review.estimate.total);
      toast.success("Pilot send approved for this exact total.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not approve.");
    } finally {
      setBusy(null);
    }
  }

  async function submit() {
    if (chargedTotal === null) return;
    setBusy("submit");
    try {
      await dmFetch(`${base}/submit`, { method: "POST", body: { environment: env, confirmedTotal: chargedTotal } });
      toast.success(env === "test" ? "Test campaign sent to Lob." : "Campaign submitted to Lob.");
      await reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not submit.");
      await runReview();
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    if (!window.confirm("Delete this draft?")) return;
    await dmFetch(base, { method: "DELETE" }).catch(() => null);
    router.push(saPath("/marketing/direct-mail"));
  }

  const step = "rounded-2xl border bg-card p-5 space-y-3";

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex-1">
          <Input value={name} onChange={(e) => setName(e.target.value)} className="text-lg font-semibold" aria-label="Campaign name" />
          <p className="mt-1 text-xs text-muted-foreground">{c.code} · Draft · Fulfilled by Lob on your own account</p>
        </div>
        <Button variant="outline" onClick={() => void save()} disabled={busy !== null}>Save draft</Button>
        <Button variant="ghost" onClick={() => void remove()}>Delete</Button>
      </div>

      <section className={step}>
        <h2 className="font-semibold">1. Audience</h2>
        <div className="flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-2"><input type="radio" checked={audienceKind === "all"} onChange={() => setAudienceKind("all")} /> All contacts with a mailing address</label>
          <label className="flex items-center gap-2"><input type="radio" checked={audienceKind === "tag"} onChange={() => setAudienceKind("tag")} /> Contacts with tag</label>
          {audienceKind === "tag" && <Input className="w-48" value={tag} onChange={(e) => setTag(e.target.value)} placeholder="e.g. farm-westover" />}
        </div>
        <p className="text-xs text-muted-foreground">
          Have a list from elsewhere? Import it under Contacts → Import, tag it, then pick that tag here. Contacts on your
          do-not-mail list or without a usable address are left out and listed in the review.
        </p>
      </section>

      <section className={step}>
        <h2 className="font-semibold">2. Template</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {MAIL_TEMPLATE_KEYS.map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setTemplateKey(k)}
              className={`rounded-xl border p-3 text-left text-sm ${templateKey === k ? "border-primary ring-1 ring-primary" : ""}`}
            >
              <div className="font-medium">{MAIL_TEMPLATES[k].name}</div>
              <div className="text-xs text-muted-foreground">{MAIL_TEMPLATES[k].description}</div>
            </button>
          ))}
        </div>
      </section>

      <section className={step}>
        <h2 className="font-semibold">3. Personalize</h2>
        {templateKey === "just_sold_postcard" && (
          <div className="grid gap-3 sm:grid-cols-2">
            {listings.length > 0 && (
              <div className="space-y-1 sm:col-span-2">
                <Label>Fill from a sold listing</Label>
                <select
                  className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                  value={property.listingId ?? ""}
                  onChange={(e) => {
                    const l = listings.find((x) => x.id === e.target.value);
                    if (!l) return;
                    setProperty({
                      address: [l.address, l.city].filter(Boolean).join(", "),
                      soldPrice: l.price ? `$${l.price.toLocaleString("en-US")}` : "",
                      photoUrl: l.photos[0] ?? "",
                      listingId: l.id,
                    });
                  }}
                >
                  <option value="">Choose…</option>
                  {listings.map((l) => <option key={l.id} value={l.id}>{l.address}, {l.city}</option>)}
                </select>
              </div>
            )}
            <div className="space-y-1"><Label>Sold property address</Label><Input value={property.address} onChange={(e) => setProperty({ ...property, address: e.target.value })} /></div>
            <div className="space-y-1"><Label>Sold price line</Label><Input value={property.soldPrice} onChange={(e) => setProperty({ ...property, soldPrice: e.target.value })} placeholder="$612,000" /></div>
            <div className="space-y-1 sm:col-span-2"><Label>Property photo (https image URL)</Label><Input value={property.photoUrl} onChange={(e) => setProperty({ ...property, photoUrl: e.target.value })} /></div>
          </div>
        )}
        {templateKey !== "just_sold_postcard" && (
          <div className="space-y-1">
            <Label>Offer line</Label>
            <Textarea value={offerLine} maxLength={280} onChange={(e) => setOfferLine(e.target.value)} placeholder="I'd be glad to prepare a free, no-obligation options review for your home." />
          </div>
        )}
        <div className="space-y-1">
          <Label>Landing page for the QR code (your own page)</Label>
          <Input value={landingUrl} onChange={(e) => setLandingUrl(e.target.value)} placeholder="https://yourdomain.com/sold/..." />
          <p className="text-xs text-muted-foreground">Each piece gets its own QR code. Scans are counted here, and form responses on that page are credited to this campaign.</p>
        </div>
        <p className="text-xs text-muted-foreground">
          Agent name, brokerage, phone, website, and disclosure come from your{" "}
          <Link className="underline" href={saPath("/business-profile")}>Business Profile</Link>: {vars.agent_name || "no agent name yet"} · {vars.brokerage || "no brokerage yet"}.
        </p>
      </section>

      <section className={step}>
        <h2 className="font-semibold">4. Layout preview (one real record merged)</h2>
        <p className="text-xs text-muted-foreground">AgentStack&apos;s draft of the layout. Lob&apos;s own rendered proof is the next step.</p>
        <Proof templateKey={templateKey} vars={vars} />
      </section>

      <section className={step}>
        <h2 className="font-semibold">5. Lob proof (required before a live send)</h2>
        <ProofPanel
          subAccountId={subAccountId}
          campaignId={c.id}
          format={template.format}
          isAdmin={isAdmin}
          saveFirst={() => save(true)}
          onChange={setProofState}
          refreshKey={savedVersion}
        />
      </section>

      <section className={step}>
        <h2 className="font-semibold">6. Review cost and confirm</h2>
        <Button onClick={() => void runReview()} disabled={busy !== null}>
          {busy === "review" && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Review recipients and cost
        </Button>
        {review && (
          <div className="space-y-4 text-sm">
            <p>
              <strong>{review.sendable}</strong> pieces will be sent. {review.skipped.length > 0 && `${review.skipped.length} left out.`}
              {review.truncated && " Only the first 2,000 contacts were considered."}
            </p>
            {review.skipped.length > 0 && (
              <details className="text-xs">
                <summary className="cursor-pointer text-muted-foreground">Who&apos;s left out and why</summary>
                <ul className="mt-2 max-h-48 overflow-auto">
                  {review.skipped.map((s) => <li key={s.contactId}>{s.name || "Unnamed contact"}: {s.reason}</li>)}
                </ul>
              </details>
            )}

            {review.estimate && <CostTable estimate={review.estimate} />}

            {review.cap.level !== "ok" && (
              <p className={`flex gap-2 rounded-lg p-3 text-xs ${review.cap.level === "block" ? "bg-destructive/10 text-destructive" : "bg-amber-50 text-amber-800 dark:bg-amber-950/30"}`}>
                <AlertTriangle className="h-4 w-4 shrink-0" /> {review.cap.message}
              </p>
            )}

            {review.blockers.length > 0 ? (
              <ul className="space-y-1 rounded-lg bg-destructive/10 p-3 text-xs text-destructive">
                {review.blockers.map((b) => <li key={b}>{b}</li>)}
              </ul>
            ) : (
              <div className="space-y-3 rounded-xl border p-4">
                <div className="flex flex-wrap gap-4">
                  <label className="flex items-center gap-2"><input type="radio" checked={env === "test"} onChange={() => { setEnv("test"); setConfirmed(false); }} /> Test send (Lob renders proofs; nothing is printed, mailed, or charged)</label>
                  <label className={`flex items-center gap-2 ${liveKey ? "" : "opacity-50"}`}><input type="radio" disabled={!liveKey} checked={env === "live"} onChange={() => { setEnv("live"); setConfirmed(false); }} /> Live send (printed and mailed; Lob bills your account)</label>
                </div>
                {env === "live" && !proofApproved && (
                  <div className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
                    Live send locked: {proofState?.gate.reason ?? "approve Lob's rendered proof in step 5 first."}
                  </div>
                )}
                {env === "live" && needsPilotApproval && (
                  <div className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
                    Pilot rule: a live send needs the agency owner&apos;s approval of this exact total ({usd(review.estimate?.total)}).
                    {isOwner && (
                      <Button size="sm" className="ml-2" variant="outline" onClick={() => void approve()} disabled={busy !== null}>Approve {usd(review.estimate?.total)}</Button>
                    )}
                  </div>
                )}
                <label className="flex items-start gap-2">
                  <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-1" />
                  <span>
                    {env === "test"
                      ? "I confirm a Test send. Total charged: $0.00."
                      : `I confirm Lob will charge my Lob account an estimated ${usd(chargedTotal)} for this send.`}
                  </span>
                </label>
                <Button onClick={() => void submit()} disabled={!confirmed || busy !== null || (env === "live" && (needsPilotApproval || !proofApproved))}>
                  {busy === "submit" && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                  {env === "test" ? "Send test to Lob" : `Send ${review.sendable} pieces`}
                </Button>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

function CostTable({ estimate }: { estimate: MailCostEstimate }) {
  return (
    <div className="rounded-xl border">
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-muted-foreground">
          <tr><th className="px-3 py-2">Item</th><th className="px-3 py-2">Qty</th><th className="px-3 py-2">Each</th><th className="px-3 py-2 text-right">Amount</th></tr>
        </thead>
        <tbody>
          {estimate.lines.map((l) => (
            <tr key={l.label} className="border-t">
              <td className="px-3 py-2">{l.label}{l.note && <div className="text-xs text-muted-foreground">{l.note}</div>}</td>
              <td className="px-3 py-2">{l.quantity}</td>
              <td className="px-3 py-2">{l.unitPrice === null ? "—" : usd(l.unitPrice)}</td>
              <td className="px-3 py-2 text-right">{usd(l.amount)}</td>
            </tr>
          ))}
          <tr className="border-t font-semibold"><td className="px-3 py-2" colSpan={3}>Estimated total (billed by Lob)</td><td className="px-3 py-2 text-right">{usd(estimate.total)}</td></tr>
        </tbody>
      </table>
      <p className="border-t px-3 py-2 text-xs text-muted-foreground">
        Rates: Lob {estimate.tier} plan, from {estimate.rateCardSource} as of {estimate.rateCardEffectiveDate}. Lob doesn&apos;t
        report a per-piece charge back to us, so your Lob invoice is the final word. Any difference shows on the campaign.
      </p>
    </div>
  );
}

function Proof({ templateKey, vars }: { templateKey: MailTemplateKey; vars: MailMergeVars }) {
  const t = MAIL_TEMPLATES[templateKey];
  const frame = (html: string, w: number, h: number, label: string, qr?: { top: number; left: number }) => (
    <figure className="space-y-1">
      <figcaption className="text-xs text-muted-foreground">{label}</figcaption>
      <div className="relative overflow-hidden rounded border bg-white" style={{ width: w, height: h }}>
        <iframe title={label} sandbox="" srcDoc={renderPreview(html, vars)} style={{ width: w / 0.6, height: h / 0.6, transform: "scale(0.6)", transformOrigin: "0 0", border: 0 }} />
        {qr && (
          <div className="absolute flex items-center justify-center border border-dashed border-gray-400 bg-white/90 text-center text-[9px] text-gray-500" style={{ top: qr.top, left: qr.left, width: 58, height: 58 }}>
            QR (Lob, per piece)
          </div>
        )}
      </div>
    </figure>
  );
  // 96px per inch at 0.6 scale.
  const px = (inches: number) => Math.round(inches * 96 * 0.6);
  if (t.format === "postcard_4x6") {
    return (
      <div className="flex flex-wrap gap-4">
        {frame(t.front!, px(6.25), px(4.25), "Front")}
        {frame(t.back!, px(6.25), px(4.25), "Back (lower right is reserved for Lob's address and postage)", { top: px(0.25), left: px(0.35) })}
      </div>
    );
  }
  return frame(t.file!, px(8.5), px(11), "Letter, page 1 (recipient address prints in the top block)", { top: px(8.6), left: px(1) });
}

// ---------------------------------------------------------------------------
// Submitted: status timeline, cost + ledger variance, scans, responses
// ---------------------------------------------------------------------------

function CampaignStatus({ detail, reload }: { detail: Detail; reload: () => Promise<void> }) {
  const { agencyRole } = useAuth();
  const { subAccountId, saPath } = useSubAccount();
  const c = detail.campaign;
  const isTest = c.environment === "test";
  const [busy, setBusy] = useState(false);

  async function mock(contactId: string, event: string) {
    setBusy(true);
    try {
      await dmFetch(`/api/sub-accounts/${subAccountId}/direct-mail/campaigns/${c.id}/pieces/${contactId}/mock-event`, { method: "POST", body: { event } });
      await reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Mock event failed.");
    } finally {
      setBusy(false);
    }
  }

  // Pieces that never reached our queue, so never reached Lob: safe to retry.
  const queueFailures = detail.pieces.filter(isQueueFailurePiece);

  async function retryQueue() {
    setBusy(true);
    try {
      const res = await dmFetch<{ published: number; publishFailures: number; firstReason: string | null }>(
        `/api/sub-accounts/${subAccountId}/direct-mail/campaigns/${c.id}/retry`,
        { method: "POST" },
      );
      if (res.publishFailures === 0) toast.success(`Re-queued ${res.published} piece${res.published === 1 ? "" : "s"}.`);
      else toast.error(res.firstReason ?? "Some pieces still couldn't be queued.");
      await reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Retry failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-2xl font-semibold">{c.name}</h1>
        <p className="text-sm text-muted-foreground">
          {c.code} · {MAIL_TEMPLATES[c.templateKey].name} · {isTest ? "Test environment: nothing printed, mailed, or charged" : "Live"} · Fulfilled by Lob
        </p>
      </header>

      <section className="rounded-2xl border bg-card p-5 text-sm">
        <h2 className="font-semibold">Proof</h2>
        <SubmittedProof campaignId={c.id} format={c.format} isTest={isTest} />
      </section>

      <div className="grid gap-3 sm:grid-cols-4">
        <Stat label="Pieces sent to Lob" value={c.totals.submitted} />
        <Stat label="Delivered" value={c.totals.delivered} />
        <Stat label="QR scans" value={c.totals.scans} />
        <Stat label="Form responses" value={detail.responses.length} />
      </div>

      <section className="rounded-2xl border bg-card p-5 text-sm">
        <h2 className="font-semibold">Cost</h2>
        <div className="mt-2 grid gap-2 sm:grid-cols-3">
          <div><div className="text-xs text-muted-foreground">You confirmed</div>{usd(c.confirmedTotal)}</div>
          <div><div className="text-xs text-muted-foreground">Ledger (rate card × what was actually sent)</div>{usd(c.ledgerTotal)}</div>
          <div>
            <div className="text-xs text-muted-foreground">Difference</div>
            {c.variance === null || c.variance === 0 ? "None" : <span className="font-medium text-amber-700">{c.variance > 0 ? "+" : ""}{usd(c.variance)}</span>}
          </div>
        </div>
        {c.variance !== null && c.variance !== 0 && (
          <p className="mt-2 text-xs text-muted-foreground">
            {c.variance < 0
              ? "Less than you confirmed, usually because some pieces were skipped or rejected and nothing was charged for them."
              : "More than you confirmed. Check your Lob invoice; this can happen if address checks went past your plan's included amount."}
          </p>
        )}
        <p className="mt-2 text-xs text-muted-foreground">Lob bills your own Lob account directly. Your Lob invoice is the final word.</p>
      </section>

      {queueFailures.length > 0 && (
        <section className="rounded-2xl border border-amber-300 bg-amber-50 p-5 text-sm text-amber-950 dark:border-amber-700 dark:bg-amber-950/30 dark:text-amber-100">
          <h2 className="font-semibold">
            {queueFailures.length} piece{queueFailures.length === 1 ? "" : "s"} never reached Lob
          </h2>
          <p className="mt-1">
            AgentStack couldn&apos;t hand {queueFailures.length === 1 ? "it" : "them"} to its sending queue, so nothing was
            printed or charged. The reason is shown on each piece below. Once that&apos;s fixed, retry. A piece can never
            print twice.
          </p>
          <Button className="mt-3" size="sm" onClick={() => void retryQueue()} disabled={busy}>
            Retry {queueFailures.length === 1 ? "this piece" : `these ${queueFailures.length} pieces`}
          </Button>
        </section>
      )}

      <section className="rounded-2xl border bg-card">
        <h2 className="border-b px-5 py-3 text-sm font-semibold">Pieces</h2>
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr><th className="px-5 py-2">Recipient</th><th className="px-3 py-2">Status</th><th className="px-3 py-2">Timeline (from Lob)</th><th className="px-3 py-2">Scans</th></tr>
          </thead>
          <tbody>
            {detail.pieces.map((p) => (
              <tr key={p.contactId} className="border-t align-top">
                <td className="px-5 py-2">
                  <Link className="hover:underline" href={saPath(`/contacts/${p.contactId}`)}>{p.recipientName || "Contact"}</Link>
                  {p.to && <div className="text-xs text-muted-foreground">{p.to.city}, {p.to.state}</div>}
                </td>
                <td className="px-3 py-2">
                  {STATUS_LABELS[p.status]}
                  {(p.error || p.skippedReason) && <div className="text-xs text-destructive">{p.error ?? p.skippedReason}</div>}
                  {p.status === "failed" && !isQueueFailurePiece(p) && <div className="text-xs text-muted-foreground">Fix the contact&apos;s address, then send it in a new campaign.</div>}
                </td>
                <td className="px-3 py-2 text-xs">
                  {p.events.map((e, i) => (
                    <div key={i}>
                      {e.mock && <span className="mr-1 rounded bg-amber-200 px-1 font-semibold text-amber-900">MOCK</span>}
                      {STATUS_LABELS[e.status]} · {new Date(e.at).toLocaleString()}
                      {e.detail && ` · ${e.detail}`}
                    </div>
                  ))}
                  {isTest && agencyRole === "owner" && p.lobId && (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {["in_transit", "delivered", "returned_to_sender"].map((ev) => (
                        <button key={ev} disabled={busy} className="rounded border px-1.5 text-[11px] text-muted-foreground hover:bg-muted" onClick={() => void mock(p.contactId, ev)}>
                          MOCK {ev.replace(/_/g, " ")}
                        </button>
                      ))}
                    </div>
                  )}
                </td>
                <td className="px-3 py-2">{p.scans}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="rounded-2xl border bg-card p-5 text-sm">
        <h2 className="font-semibold">Contacts from this campaign</h2>
        {detail.responses.length === 0 ? (
          <p className="mt-1 text-muted-foreground">No form responses credited to {c.code} yet.</p>
        ) : (
          <ul className="mt-2 divide-y">
            {detail.responses.map((r) => (
              <li key={r.contactId} className="py-1.5"><Link className="hover:underline" href={saPath(`/contacts/${r.contactId}`)}>{r.name || "Contact"}</Link></li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-1 text-2xl font-semibold">{value}</div>
    </div>
  );
}

/** Client mirror of isQueueFailure() in campaigns-service (server-only). */
function isQueueFailurePiece(p: { status: string; lobId: string | null; error: string | null; queueFailed?: boolean }): boolean {
  if (p.status !== "failed" || p.lobId) return false;
  return p.queueFailed === true || (p.error ?? "").startsWith("Could not queue this piece.");
}

/** Read-only proof on a submitted campaign: Lob's rendering + who approved it, or a labelled placeholder. */
function SubmittedProof({ campaignId, format, isTest }: { campaignId: string; format: Campaign["format"]; isTest: boolean }) {
  const { subAccountId } = useSubAccount();
  const [state, setState] = useState<ProofState | null | undefined>(undefined);
  useEffect(() => {
    dmFetch<ProofState>(`/api/sub-accounts/${subAccountId}/direct-mail/campaigns/${campaignId}/proof`)
      .then(setState)
      .catch(() => setState(null));
  }, [subAccountId, campaignId]);
  if (state === undefined) return <p className="text-xs text-muted-foreground">Loading…</p>;
  const proof = state?.proof?.status === "ready" ? state.proof : null;
  if (!proof) {
    return (
      <div className="mt-2 space-y-2">
        <ProofPlaceholder format={format} label={isTest ? "Test mode — no proof is rendered" : "No proof on file"} />
        {isTest && (
          <p className="text-xs text-muted-foreground">
            This test send went out without a Lob proof. Before a live send, render and approve the proof in the campaign builder.
          </p>
        )}
      </div>
    );
  }
  return (
    <div className="mt-2 space-y-2">
      <div className="flex flex-wrap gap-4">
        {proof.pageImages.map((src, i) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={i} src={src} alt={`Lob proof page ${i + 1}`} className="rounded-lg border" style={{ maxWidth: 320 }} />
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        {state?.approval
          ? `Approved by ${state.approval.approvedByEmail ?? "an admin"} on ${new Date(state.approval.approvedAt).toLocaleString()}.`
          : "Rendered by Lob; not approved (test sends don't require approval)."}
      </p>
    </div>
  );
}
