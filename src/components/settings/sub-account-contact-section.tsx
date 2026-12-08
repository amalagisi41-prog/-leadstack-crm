"use client";

import {
  EXAMPLE_PLACEHOLDER_CLASS,
  EXAMPLE_VALUES,
  examplePlaceholder,
  realValueOrEmpty,
} from "@/lib/forms/example-values";
import { useEffect, useState, type FormEvent } from "react";
import { Building2, Mail, Phone, User as UserIcon, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { useSubAccount } from "@/context/sub-account-context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { BusinessProfileContent } from "@/types/business-profile";
import { withoutTemplates } from "@/lib/business-profile/templates";

export function SubAccountContactSection() {
  const { subAccount, subAccountId, isAdmin } = useSubAccount();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [saving, setSaving] = useState(false);
  const [bp, setBp] = useState<{ name: string; email: string; phone: string } | null>(null);
  const stored = {
    name: realValueOrEmpty(subAccount?.accountContact?.name),
    email: realValueOrEmpty(subAccount?.accountContact?.email),
    phone: realValueOrEmpty(subAccount?.accountContact?.phone),
  };
  const hasStored = Boolean(stored.name || stored.email || stored.phone);

  // Live inheritance (Prompt 70 B3): with nothing saved here, the contact
  // IS the Blueprint's. Saving different values marks it "edited here".
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/sub-accounts/${subAccountId}/business-profile`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { profile?: Partial<BusinessProfileContent> } | null) => {
        if (cancelled || !d?.profile) return;
        const p = withoutTemplates(d.profile);
        setBp({ name: (p.agentName ?? "").trim(), email: (p.email ?? "").trim(), phone: (p.phone ?? "").trim() });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [subAccountId]);

  useEffect(() => {
    const src = hasStored ? stored : bp ?? stored;
    setName(src.name);
    setEmail(src.email);
    setPhone(src.phone);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subAccount, bp]);

  if (!isAdmin) return null;

  const inherited = !hasStored && Boolean(bp && (bp.name || bp.email || bp.phone));
  const edited = hasStored && bp !== null && (stored.name !== bp.name || stored.email !== bp.email || stored.phone !== bp.phone);

  async function resetToBlueprint() {
    if (!bp) return;
    setName(bp.name);
    setEmail(bp.email);
    setPhone(bp.phone);
    await fetch(`/api/agency/sub-accounts/${subAccountId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accountContact: null }),
    });
    toast.success("Using your Business Blueprint contact again.");
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const trimmedName = name.trim();
      const trimmedEmail = email.trim();
      const trimmedPhone = phone.trim();
      const payload =
        !trimmedName && !trimmedEmail && !trimmedPhone
          ? null
          : { name: trimmedName, email: trimmedEmail, phone: trimmedPhone };
      const res = await fetch(`/api/agency/sub-accounts/${subAccountId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accountContact: payload }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? "Could not save.");
      toast.success(payload ? "Account contact saved." : "Account contact cleared.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="rounded-2xl border bg-card p-5">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-500/10 text-teal-600 dark:text-teal-400">
            <Building2 className="h-4 w-4" />
          </span>
          <div>
            <h2 className="text-sm font-semibold">Account contact</h2>
            <p className="text-xs text-muted-foreground">
              Primary point of contact at the client. Shown on the dashboard.
            </p>
          </div>
        </div>
        {inherited ? (
          <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground" data-testid="contact-inherited">From your Business Blueprint</span>
        ) : edited ? (
          <span className="flex shrink-0 items-center gap-2 text-[11px] text-muted-foreground" data-testid="contact-edited">
            Edited here
            <Button type="button" variant="ghost" size="sm" className="h-7 text-xs" onClick={() => void resetToBlueprint()}>
              <Wand2 className="mr-1 h-3.5 w-3.5" /> Use Blueprint values
            </Button>
          </span>
        ) : null}
      </div>

      <form onSubmit={handleSave} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="contact-name">Name</Label>
          <div className="relative">
            <UserIcon className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="contact-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={examplePlaceholder(EXAMPLE_VALUES.contactName)}
              className={`pl-8 ${EXAMPLE_PLACEHOLDER_CLASS}`}
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="contact-email">Email</Label>
          <div className="relative">
            <Mail className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="contact-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={examplePlaceholder(EXAMPLE_VALUES.contactEmail)}
              className={`pl-8 ${EXAMPLE_PLACEHOLDER_CLASS}`}
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="contact-phone">Phone</Label>
          <div className="relative">
            <Phone className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="contact-phone"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder={examplePlaceholder(EXAMPLE_VALUES.contactPhone)}
              className={`pl-8 ${EXAMPLE_PLACEHOLDER_CLASS}`}
            />
          </div>
          <p className="text-[11px] text-muted-foreground">
            E.164 format recommended. Leave any field blank to omit it.
          </p>
        </div>

        <div className="flex justify-end">
          <Button type="submit" disabled={saving}>
            {saving ? "Saving…" : "Save changes"}
          </Button>
        </div>
      </form>
    </section>
  );
}
