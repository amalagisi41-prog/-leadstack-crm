"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Loader2, Mail } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { DirectMailRateCard, LobTier, TierRates } from "@/types/direct-mail";

/**
 * Agency → Settings → Direct Mail rate card.
 *
 * Lob publishes no pricing API, so the agency owner copies Lob's published
 * prices here (one tier at a time). Every Direct Mail cost review in this
 * agency's workspaces reads this card; nothing is hard-coded in the app.
 * Renders only for agency owners.
 */

const TIERS: Array<{ key: LobTier; label: string }> = [
  { key: "developer", label: "Developer (free)" },
  { key: "startup", label: "Startup" },
  { key: "growth", label: "Growth" },
  { key: "enterprise", label: "Enterprise" },
];

interface FormState {
  source: string;
  effectiveDate: string;
  salesTaxOnPieces: boolean;
  postcard: string;
  letter: string;
  monthlyCap: string;
  annualCap: string;
  avIncluded: string;
  avOverage: string;
  subscription: string;
}

const EMPTY: FormState = {
  source: "https://help.lob.com/print-and-mail/ready-to-get-started/pricing-details",
  effectiveDate: new Date().toISOString().slice(0, 10),
  salesTaxOnPieces: false,
  postcard: "",
  letter: "",
  monthlyCap: "",
  annualCap: "",
  avIncluded: "",
  avOverage: "",
  subscription: "",
};

const s = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n));

function fromCard(card: DirectMailRateCard | null, tier: LobTier): FormState {
  if (!card) return EMPTY;
  const t = card.tiers[tier];
  return {
    source: card.source,
    effectiveDate: card.effectiveDate,
    salesTaxOnPieces: card.salesTaxOnPieces,
    postcard: s(t?.perPiece.postcard_4x6),
    letter: s(t?.perPiece.letter_bw),
    monthlyCap: s(t?.monthlyMailingCap),
    annualCap: s(t?.annualMailingCap),
    avIncluded: s(t?.avIncludedPerMonth),
    avOverage: s(t?.avOveragePerRequest),
    subscription: s(t?.monthlySubscription),
  };
}

export function DirectMailRateCardSection() {
  const { agencyRole } = useAuth();
  const [card, setCard] = useState<DirectMailRateCard | null>(null);
  const [usingDefault, setUsingDefault] = useState(false);
  const [tier, setTier] = useState<LobTier>("developer");
  const [form, setForm] = useState<FormState>(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);

  const load = useCallback(async (showTier: LobTier = "developer") => {
    const res = await fetch("/api/agency/direct-mail/rate-card", { credentials: "include" });
    if (!res.ok) return;
    const d = (await res.json()) as { rateCard: DirectMailRateCard | null; defaultCard: DirectMailRateCard | null };
    const effective = d.rateCard ?? d.defaultCard;
    setUsingDefault(!d.rateCard && !!d.defaultCard);
    setCard(effective);
    setForm(fromCard(effective, showTier));
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (agencyRole === "owner") void load();
  }, [agencyRole, load]);

  if (agencyRole !== "owner" || !loaded) return null;

  const num = (v: string) => (v.trim() === "" ? null : Number(v));

  async function save() {
    setSaving(true);
    setErrors([]);
    const rates: TierRates = {
      perPiece: {
        ...(num(form.postcard) !== null ? { postcard_4x6: num(form.postcard)! } : {}),
        ...(num(form.letter) !== null ? { letter_bw: num(form.letter)! } : {}),
      },
      monthlyMailingCap: num(form.monthlyCap),
      annualMailingCap: num(form.annualCap),
      avIncludedPerMonth: num(form.avIncluded) ?? 0,
      avOveragePerRequest: num(form.avOverage) ?? 0,
      monthlySubscription: num(form.subscription),
    };
    const next: DirectMailRateCard = {
      source: form.source,
      effectiveDate: form.effectiveDate,
      salesTaxOnPieces: form.salesTaxOnPieces,
      tiers: { ...(usingDefault ? {} : (card?.tiers ?? {})), [tier]: rates },
    };
    try {
      const res = await fetch("/api/agency/direct-mail/rate-card", {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(next),
      });
      const d = (await res.json().catch(() => ({}))) as { error?: string; errors?: string[] };
      if (!res.ok) {
        setErrors(d.errors ?? [d.error ?? "Could not save."]);
        return;
      }
      toast.success("Rate card saved.");
      await load(tier);
    } finally {
      setSaving(false);
    }
  }

  const field = (k: keyof FormState, label: string, hint?: string) => (
    <div className="space-y-1">
      <Label htmlFor={`rc-${k}`}>{label}</Label>
      <Input
        id={`rc-${k}`}
        inputMode="decimal"
        value={String(form[k])}
        onChange={(e) => setForm({ ...form, [k]: e.target.value })}
      />
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );

  return (
    <section className="rounded-2xl border bg-card p-6">
      <header className="mb-4 flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-500/10 text-amber-600">
          <Mail className="h-4 w-4" />
        </span>
        <div>
          <h2 className="text-base font-semibold">Direct Mail rate card</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Lob&apos;s published prices, used for every Direct Mail cost review in your workspaces. Lob has no pricing
            API, so copy these from Lob&apos;s pricing page and update them when Lob changes its prices. Lob bills each
            workspace directly; these figures only power the estimate.
          </p>
          {usingDefault && (
            <p className="mt-1 text-xs text-amber-700">Showing the platform default. Saving creates your agency&apos;s own card.</p>
          )}
          {!card && <p className="mt-1 text-xs text-amber-700">No rate card yet. Mail can&apos;t be priced until you save one.</p>}
        </div>
      </header>

      <div className="space-y-4 text-sm">
        <div className="space-y-1">
          <Label htmlFor="rc-tier">Lob plan</Label>
          <select
            id="rc-tier"
            className="h-9 rounded-md border bg-background px-2 text-sm"
            value={tier}
            onChange={(e) => {
              const t = e.target.value as LobTier;
              setTier(t);
              setForm(fromCard(card, t));
            }}
          >
            {TIERS.map((t) => (
              <option key={t.key} value={t.key}>
                {t.label}
              </option>
            ))}
          </select>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {field("postcard", "4x6 postcard, First Class (USD each)")}
          {field("letter", "One-page B&W letter, First Class (USD each)")}
          {field("monthlyCap", "Monthly mailing cap", "Blank if Lob publishes none.")}
          {field("annualCap", "Annual mailing cap", "Blank if Lob publishes none.")}
          {field("avIncluded", "US address checks included per month")}
          {field("avOverage", "Each address check after that (USD)")}
          {field("subscription", "Lob plan fee per month (USD)", "Informational only.")}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor="rc-source">Copied from</Label>
            <Input id="rc-source" value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value })} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="rc-date">Prices as of</Label>
            <Input id="rc-date" type="date" value={form.effectiveDate} onChange={(e) => setForm({ ...form, effectiveDate: e.target.value })} />
          </div>
        </div>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={form.salesTaxOnPieces}
            onChange={(e) => setForm({ ...form, salesTaxOnPieces: e.target.checked })}
          />
          Lob adds sales tax to mail pieces (it stopped on Oct 1, 2026; leave unticked unless Lob changes that)
        </label>
        {errors.length > 0 && (
          <ul className="rounded-lg bg-destructive/10 p-3 text-xs text-destructive">
            {errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        )}
        <Button onClick={() => void save()} disabled={saving}>
          {saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Save rate card
        </Button>
      </div>
    </section>
  );
}
