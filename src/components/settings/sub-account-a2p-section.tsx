"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, FileUp, Loader2, Lock, Trash2 } from "lucide-react";
import { GuidedSetupCard } from "@/components/guided-setup/guided-setup-card";
import type { GuidedSetup, GuidedStep } from "@/lib/guided-setup/types";
import { useSubAccount } from "@/context/sub-account-context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  A2P_ENTITY_TYPES,
  A2P_OPT_IN_METHODS,
  A2P_STEPS,
  A2P_USE_CASES,
  MAX_SAMPLES,
  a2pTrackFor,
  checkCompleteness,
  checkSamples,
  draftFromStored,
  maskEin,
  normalizeEin,
  type A2pDraft,
  type A2pEntityType,
  type A2pOptInMethod,
} from "@/lib/a2p/registration";
import type { A2pRegistration } from "@/types";

const SELECT =
  "flex h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 [&_option]:bg-background [&_option]:text-foreground";

const toDraft = (r: A2pRegistration | null | undefined): A2pDraft => draftFromStored(r);

/**
 * The accordion opens on the step the card header names as current: the first
 * step that isn't finished. Saved wizard progress is only a starting point.
 */
const firstOpenStep = (saved: number | undefined): number => {
  const savedIdx = Math.min(Math.max((saved ?? 1) - 1, 0), A2P_STEPS.length - 1);
  return savedIdx + 1;
};

function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

const BP_KEYS = ["businessLegalName", "street", "city", "state", "zip", "websiteUrl", "supportEmail", "supportPhone", "repFirstName", "repLastName", "repEmail", "repPhone"] as const;
type BpKey = (typeof BP_KEYS)[number];
type BpValues = Record<BpKey, string>;
/** Where each A2P field lives in the Business Blueprint (for "Update Blueprint"). */
const BP_FIELD: Partial<Record<BpKey, string>> = {
  businessLegalName: "businessLegalName", street: "officeStreet", city: "officeCity", state: "officeState", zip: "officeZip",
  websiteUrl: "website", supportEmail: "email", supportPhone: "phone", repEmail: "email", repPhone: "phone",
};

function Missing({ items }: { items: string[] }) {
  if (items.length === 0) {
    return (
      <p className="flex items-center gap-1.5 text-sm text-emerald-700 dark:text-emerald-400">
        <CheckCircle2 className="h-4 w-4" /> This step is complete.
      </p>
    );
  }
  return (
    <div className="rounded-lg border border-amber-300/60 bg-amber-50 p-3 text-sm dark:border-amber-500/30 dark:bg-amber-500/10">
      <p className="font-medium">Still needed on this step:</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-5">
        {items.map((m) => (
          <li key={m}>{m}</li>
        ))}
      </ul>
    </div>
  );
}

/**
 * A2P 10DLC registration as a guided wizard (phase 1–2 of the rebuild).
 *
 * Collects a complete, carrier-shaped dataset and names exactly what's
 * missing. It never pretends to submit: real submission to Twilio arrives in
 * a later phase, and the Review step says so in plain words.
 */
export function SubAccountA2pSection() {
  const { subAccountId, subAccount, isAdmin, saPath } = useSubAccount();
  const saved = subAccount?.a2pRegistration ?? null;
  const [draft, setDraft] = useState<A2pDraft>(() => toDraft(saved));
  const [step, setStep] = useState<number>(() => firstOpenStep(saved?.wizardStep));
  const [ein, setEin] = useState("");
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [checking, setChecking] = useState(false);
  const [removeConfirmOpen, setRemoveConfirmOpen] = useState(false);
  const hydrated = useRef(false);
  const businessLegalNameTouched = useRef(false);
  const [blueprintLoaded, setBlueprintLoaded] = useState(false);
  const [bp, setBp] = useState<BpValues | null>(null);
  const [keepBoth, setKeepBoth] = useState<Record<string, boolean>>({});

  // Hydrate once from the live doc; later snapshots mustn't wipe typing.
  useEffect(() => {
    if (!hydrated.current && subAccount) {
      hydrated.current = true;
      setDraft(toDraft(subAccount.a2pRegistration));
      setStep(firstOpenStep(subAccount.a2pRegistration?.wizardStep));
    }
  }, [subAccount]);

  // Suggest a legal name from the Business Blueprint, never the short
  // workspace name (e.g. "Main") — that isn't anyone's legal name.
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/sub-accounts/${subAccountId}/business-profile`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { profile?: Record<string, string | undefined>; ownerName?: string } | null) => {
        const p = data?.profile;
        if (cancelled || !p) return;
        const t = (x?: string) => (x ?? "").trim();
        // A person's name only: the Blueprint's representative, else the
        // workspace owner's own name. Never split a business/brand name.
        const person = t(p.representativeName) || t(data?.ownerName);
        const [first, ...rest] = person ? person.split(/\s+/) : [""];
        const map: BpValues = {
          // The Blueprint's full business name, never a short workspace label.
          // The registering legal entity as stored — never the brokerage.
          businessLegalName: t(p.businessLegalName),
          street: t(p.officeStreet),
          city: t(p.officeCity),
          state: t(p.officeState),
          zip: t(p.officeZip),
          websiteUrl: t(p.website),
          supportEmail: t(p.email),
          supportPhone: t(p.phone),
          repFirstName: first ?? "",
          repLastName: rest.join(" "),
          repEmail: t(p.email),
          repPhone: t(p.phone),
        };
        setBp(map);
        setDraft((d) => {
          const next = { ...d };
          for (const k of BP_KEYS) {
            const cur = String(next[k] ?? "").trim();
            const short = k === "businessLegalName" && cur && map[k] && map[k] !== cur && map[k].toLowerCase().startsWith(cur.toLowerCase());
            // A rep name previously split from the business name is cleared.
            const fakeRep = (k === "repFirstName" || k === "repLastName") && !person && cur && [t(p.brokerage), t(p.businessLegalName), t(p.agentName)].some((b) => b && b.toLowerCase().includes(cur.toLowerCase()));
            if (fakeRep) (next[k] as string) = "";
            else if ((!cur || short) && map[k] && !(k === "businessLegalName" && businessLegalNameTouched.current)) (next[k] as string) = map[k];
          }
          return next;
        });
      })
      .catch(() => {})
      .finally(() => { if (!cancelled) setBlueprintLoaded(true); });
    return () => {
      cancelled = true;
    };
  }, [subAccountId]);

  const hasNumber = !!subAccount?.twilioConfig?.enabled && !!subAccount?.twilioConfig?.fromNumber;
  const completeness = useMemo(() => checkCompleteness(draft, { hasNumber }), [draft, hasNumber]);
  const gapFor = (id: string) => completeness.gaps.find((g) => g.step === id)?.missing ?? [];
  const track = a2pTrackFor(draft.entityType);
  const sampleCheck = checkSamples(draft.sampleMessages, draft.businessLegalName);
  // Prompt 71 #8: every Blueprint-sourced value is labelled; an edit here
  // shows the divergence state; a value the Blueprint lacks says where to add it.
  const BpNote = ({ k }: { k: BpKey }) => {
    if (!bp) return null;
    const mine = String(draft[k] ?? "").trim();
    const theirs = bp[k];
    if (!theirs) {
      return (
        <p className="text-[11px] text-muted-foreground" data-testid={`bp-missing-${k}`}>
          Not in your Business Blueprint yet —{" "}
          <Link href={saPath("/business-profile")} className="text-primary underline underline-offset-2">add it there once</Link> and it fills in everywhere.
        </p>
      );
    }
    if (mine === theirs) return <p className="text-[11px] text-muted-foreground" data-testid={`bp-from-${k}`}>From your Business Blueprint</p>;
    if (keepBoth[k]) return <p className="text-[11px] text-muted-foreground">Kept different from your Blueprint ({theirs}).</p>;
    return (
      <p className="flex flex-wrap items-center gap-2 text-[11px] text-amber-800 dark:text-amber-300" data-testid={`bp-differs-${k}`}>
        Differs from your Blueprint ({theirs || "empty"}) —
        {BP_FIELD[k] && (
          <button
            type="button"
            className="underline"
            onClick={async () => {
              const res = await fetch(`/api/sub-accounts/${subAccountId}/business-profile`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ [BP_FIELD[k]!]: mine }),
              });
              if (res.ok) {
                setBp((b) => (b ? { ...b, [k]: mine } : b));
                toast.success("Business Blueprint updated.");
              } else toast.error("Couldn't update the Blueprint.");
            }}
          >
            Update Blueprint
          </button>
        )}
        <button type="button" className="underline" onClick={() => setKeepBoth((x) => ({ ...x, [k]: true }))}>Keep both</button>
      </p>
    );
  };

  const set = <K extends keyof A2pDraft>(key: K, value: A2pDraft[K]) => {
    if (key === "businessLegalName") businessLegalNameTouched.current = true;
    setDraft((d) => ({ ...d, [key]: value }));
  };

  async function save(nextStep?: number) {
    if (!isAdmin) return;
    if (ein.trim() && !normalizeEin(ein)) {
      toast.error("That EIN doesn't look right. It's 9 digits, written like 12-3456789.");
      return;
    }
    setSaving(true);
    try {
      const { einSet: _a, einLast4: _b, einDocumentName: _c, privacyUrlOk: _d, termsUrlOk: _e, privacyMentionsMobile: _f, ...fields } = draft;
      const res = await fetch(`/api/sub-accounts/${subAccountId}/a2p-registration`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...fields,
          businessType: A2P_ENTITY_TYPES.find((t) => t.id === draft.entityType)?.label ?? "",
          sampleMessages: draft.sampleMessages,
          ...(ein.trim() ? { ein } : {}),
          wizardStep: nextStep ?? step,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; registration?: A2pRegistration };
      if (!res.ok) throw new Error(data.error ?? "Couldn't save. Try again.");
      if (data.registration) {
        setDraft((d) => ({
          ...d,
          einSet: data.registration?.einSet === true,
          einLast4: data.registration?.einLast4 ?? null,
          privacyUrlOk: data.registration?.privacyUrlOk ?? d.privacyUrlOk,
          termsUrlOk: data.registration?.termsUrlOk ?? d.termsUrlOk,
        }));
      }
      setEin("");
      if (nextStep) setStep(nextStep);
      toast.success("Saved. You can leave and pick up here later.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't save.");
    } finally {
      setSaving(false);
    }
  }

  async function upload(file: File) {
    setUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch(`/api/sub-accounts/${subAccountId}/a2p-registration/document`, { method: "POST", body: form });
      const data = (await res.json().catch(() => ({}))) as { error?: string; einDocument?: { name: string } };
      if (!res.ok) throw new Error(data.error ?? "Upload failed.");
      set("einDocumentName", data.einDocument?.name ?? file.name);
      toast.success("EIN letter uploaded.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setUploading(false);
    }
  }

  async function removeEinLetter() {
    setUploading(true);
    try {
      const res = await fetch(`/api/sub-accounts/${subAccountId}/a2p-registration/document`, { method: "DELETE" });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Could not delete the file.");
      set("einDocumentName", null);
      setRemoveConfirmOpen(false);
      toast.success("EIN letter removed.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete the file.");
    } finally {
      setUploading(false);
    }
  }

  async function checkUrls() {
    setChecking(true);
    try {
      await save();
      const res = await fetch(`/api/sub-accounts/${subAccountId}/a2p-registration/check-urls`, { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as Partial<A2pDraft> & { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Couldn't check the links.");
      setDraft((d) => ({
        ...d,
        privacyUrlOk: data.privacyUrlOk ?? null,
        termsUrlOk: data.termsUrlOk ?? null,
        privacyMentionsMobile: data.privacyMentionsMobile ?? null,
      }));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't check the links.");
    } finally {
      setChecking(false);
    }
  }

  const stepIds = A2P_STEPS.map((s) => s.id);

  // Prompt 70 A8: the same Guided Setup accordion as Lob. A step is locked
  // until the one before it is finished; the phone-number step "waits"
  // (it doesn't lock the rest) because AgentStack-managed numbers aren't live.
  const doneSet = new Set<string>(completeness.stepsDone);
  const statusOf = (id: string): GuidedStep["status"] => {
    if (id === "number") return hasNumber ? "done" : "waiting";
    if (id === "review") return completeness.complete ? "waiting" : "todo";
    if (id === "status") return "todo";
    return doneSet.has(id) ? "done" : "todo";
  };
  const EVIDENCE: Record<string, string> = {
    number: hasNumber ? `Texting from ${subAccount?.twilioConfig?.fromNumber}.` : "No phone number connected yet.",
    business: doneSet.has("business") ? "Business details are complete." : "Some business details are still needed.",
    campaign: doneSet.has("campaign") ? "Texting details are complete." : "Some texting details are still needed.",
    review: completeness.complete ? "Everything carriers need is filled in. Submitting isn't available yet." : "Finish the items listed here before it can be submitted.",
    status: "Not submitted. Nothing has been sent to carriers yet.",
  };
  const VERIFY: Record<string, string> = {
    number: "Completes when a phone number is connected to this workspace.",
    business: "Completes when every required business detail is filled in.",
    campaign: "Completes when every required texting detail is filled in.",
    review: "Can't be checked yet: submitting to carriers isn't available, so this step waits.",
    status: "Shows the carriers' real decision once submission is available.",
  };
  let blocked = false;
  // The header names the first step that isn't finished; the open step matches it.
  const headerCurrentIndex = Math.max(0, A2P_STEPS.map((st) => statusOf(st.id)).findIndex((st) => st !== "done" && st !== "confirmed"));
  const guided: GuidedSetup = {
    key: "texting",
    name: "Texting",
    idleLabel: "Not started",
    steps: A2P_STEPS.map((st) => {
      const status = statusOf(st.id);
      const locked = blocked;
      if (status === "todo" || status === "failed") blocked = true;
      return {
        id: st.id,
        title: st.label,
        status,
        evidence: EVIDENCE[st.id],
        howTo: [],
        verification: VERIFY[st.id],
        locked,
        waiting:
          st.id === "number" && !hasNumber
            ? {
                on: "a phone number for this workspace",
                whoseMove: "Yours: connect a number from your own Twilio account under Settings → SMS (advanced). AgentStack-provided numbers aren't available yet.",
                whenClear: "This step turns done and the rest stays as you left it.",
              }
            : st.id === "review" && completeness.complete
              ? {
                  on: "AgentStack's carrier submission, which isn't available yet",
                  whoseMove: "AgentStack's. Nothing more is needed from you; your answers are saved.",
                  whenClear: "You'll review the registration fees and confirm before anything is sent.",
                }
              : null,
      };
    }),
  };

  const bodyFor = (current: string) => (
    <div className="w-full space-y-4">
      {current === "number" && (
        <div className="space-y-4">
          <p className="text-sm">Registration covers a specific phone number, so the number comes first.</p>
          {hasNumber ? (
            <p className="rounded-lg border bg-background p-3 text-sm">
              This workspace texts from <strong>{subAccount?.twilioConfig?.fromNumber}</strong>.
            </p>
          ) : (
            <div className="rounded-lg border bg-background p-3 text-sm">
              <p className="font-medium">No Twilio number is connected to this workspace yet.</p>
              <p className="mt-1 text-muted-foreground">
                If you already have a Twilio account, you&apos;ll connect it in the advanced step. If you don&apos;t, use the box above to create one first. AgentStack-managed provisioning is not live yet. For now, connect a number from your own Twilio account under{" "}
                <Link href={`${saPath("/dashboard/settings")}?tab=messaging#sms`} className="text-primary underline underline-offset-2">Settings → SMS</Link>{" "}
                (advanced). You can fill in the next steps now either way.
              </p>
            </div>
          )}
          <Missing items={gapFor("number")} />
        </div>
      )}

      {current === "business" && (
        <div className="space-y-5">
          {!blueprintLoaded ? <p className="text-sm text-muted-foreground">Loading the Business Blueprint…</p> : null}
          <Field id="a2p-legal" label="Your business legal name" hint="This is your real estate business, not AgentStack. Enter it exactly as on your tax and business records; a sole proprietor uses their own legal name.">
            <Input id="a2p-legal" value={draft.businessLegalName} disabled={!blueprintLoaded} onChange={(e) => set("businessLegalName", e.target.value)} /><BpNote k="businessLegalName" />
          </Field>
          <Field id="a2p-entity" label="Business type">
            <select id="a2p-entity" className={SELECT} value={draft.entityType} onChange={(e) => set("entityType", e.target.value as A2pEntityType)}>
              <option value="">Choose…</option>
              {A2P_ENTITY_TYPES.map((t) => (
                <option key={t.id} value={t.id}>{t.label}</option>
              ))}
            </select>
            {draft.entityType ? (
              <p className="text-xs text-muted-foreground">{A2P_ENTITY_TYPES.find((t) => t.id === draft.entityType)?.help}</p>
            ) : null}
          </Field>
          {track === "standard" && draft.entityType ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="a2p-ein" label="EIN (tax ID)" hint={draft.einSet ? `Saved: ${maskEin(draft.einLast4)}. Enter a new one only to replace it.` : "9 digits, like 12-3456789. Stored securely and shown masked after saving."}>
                <Input id="a2p-ein" inputMode="numeric" autoComplete="off" value={ein} onChange={(e) => setEin(e.target.value)} placeholder={draft.einSet ? maskEin(draft.einLast4) : "12-3456789"} />
              </Field>
              <Field id="a2p-doc" label="EIN letter (CP-575 or 147C)" hint={draft.einDocumentName ? `Uploaded: ${draft.einDocumentName}` : "PDF, PNG or JPEG up to 10 MB."}>
                <div className="flex flex-wrap gap-2">
                  <label className="flex h-9 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm hover:bg-muted/40">
                    {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileUp className="h-4 w-4" />}
                    {draft.einDocumentName ? "Replace file" : "Upload file"}
                    <input id="a2p-doc" type="file" accept="application/pdf,image/png,image/jpeg" className="sr-only" disabled={!isAdmin || uploading} onChange={(e) => { if (e.target.files?.[0]) upload(e.target.files[0]); e.currentTarget.value = ""; }} />
                  </label>
                  {draft.einDocumentName ? (
                    <Button type="button" variant="outline" size="sm" disabled={!isAdmin || uploading} onClick={() => setRemoveConfirmOpen(true)}>
                      <Trash2 className="mr-1 h-4 w-4" /> Remove file
                    </Button>
                  ) : null}
                </div>
              </Field>
            </div>
          ) : null}
          {draft.entityType === "sole_proprietor" ? (
            <div className="rounded-lg border bg-muted/40 p-3 text-sm">
              <p className="font-medium">Draft path: Low-Volume Sole Proprietor</p>
              <p className="mt-1 text-muted-foreground">This path is for your own identity when you do not have an EIN and is limited to one number per brand. Eligibility is not confirmed until the provider reviews your registration. AgentStack&apos;s ISV profile is separate.</p>
            </div>
          ) : draft.entityType ? (
            <div className="rounded-lg border bg-muted/40 p-3 text-sm">
              <p className="font-medium">Draft path: Standard business registration</p>
              <p className="mt-1 text-muted-foreground">This path requires your business&apos;s own EIN. Eligibility is not confirmed until the provider reviews your registration. AgentStack&apos;s ISV profile is separate from your customer brand and campaign.</p>
            </div>
          ) : null}
          <fieldset className="grid gap-4 sm:grid-cols-2">
            <legend className="mb-2 text-sm font-medium">Business address</legend>
            <Field id="a2p-street" label="Street"><Input id="a2p-street" value={draft.street} onChange={(e) => set("street", e.target.value)} /><BpNote k="street" /></Field>
            <Field id="a2p-city" label="City"><Input id="a2p-city" value={draft.city} onChange={(e) => set("city", e.target.value)} /><BpNote k="city" /></Field>
            <Field id="a2p-state" label="State"><Input id="a2p-state" maxLength={2} value={draft.state} onChange={(e) => set("state", e.target.value.toUpperCase())} placeholder="CT" /><BpNote k="state" /></Field>
            <Field id="a2p-zip" label="ZIP"><Input id="a2p-zip" inputMode="numeric" value={draft.zip} onChange={(e) => set("zip", e.target.value)} /><BpNote k="zip" /></Field>
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field id="a2p-web" label="Website"><Input id="a2p-web" value={draft.websiteUrl} onChange={(e) => set("websiteUrl", e.target.value)} placeholder="https://" /><BpNote k="websiteUrl" /></Field>
            <Field id="a2p-semail" label="Support email" hint="Where customers can reach you."><Input id="a2p-semail" type="email" value={draft.supportEmail} onChange={(e) => set("supportEmail", e.target.value)} placeholder="name@example.com" /><BpNote k="supportEmail" /></Field>
            <Field id="a2p-sphone" label="Support phone"><Input id="a2p-sphone" value={draft.supportPhone} onChange={(e) => set("supportPhone", e.target.value)} /><BpNote k="supportPhone" /></Field>
          </div>
          <fieldset className="grid gap-4 sm:grid-cols-2">
            <legend className="mb-1 text-sm font-medium">Authorized representative</legend>
            <p className="text-xs text-muted-foreground sm:col-span-2">The person carriers can contact about this registration. Not the same as your customer support contact.</p>
            <Field id="a2p-rfirst" label="First name"><Input id="a2p-rfirst" value={draft.repFirstName} onChange={(e) => set("repFirstName", e.target.value)} /><BpNote k="repFirstName" /></Field>
            <Field id="a2p-rlast" label="Last name"><Input id="a2p-rlast" value={draft.repLastName} onChange={(e) => set("repLastName", e.target.value)} /><BpNote k="repLastName" /></Field>
            <Field id="a2p-remail" label="Email"><Input id="a2p-remail" type="email" value={draft.repEmail} onChange={(e) => set("repEmail", e.target.value)} placeholder="name@example.com" /><BpNote k="repEmail" /></Field>
            <Field id="a2p-rphone" label="Phone"><Input id="a2p-rphone" value={draft.repPhone} onChange={(e) => set("repPhone", e.target.value)} /><BpNote k="repPhone" /></Field>
          </fieldset>
          <Missing items={gapFor("business")} />
        </div>
      )}

      {current === "campaign" && (
        <div className="space-y-5">
          <Field id="a2p-usecase" label="What will you use texting for?">
            <select id="a2p-usecase" className={SELECT} value={draft.useCase} onChange={(e) => set("useCase", e.target.value)}>
              <option value="">Choose…</option>
              {A2P_USE_CASES.map((u) => (
                <option key={u.id} value={u.id}>{u.label}: {u.help}</option>
              ))}
            </select>
          </Field>
          <Field id="a2p-summary" label="Describe your texting" hint="Who you text, why, and how often. Carriers read this.">
            <Textarea id="a2p-summary" rows={3} value={draft.useCaseSummary} onChange={(e) => set("useCaseSummary", e.target.value)} />
          </Field>
          <div className="space-y-3">
            <p className="text-sm font-medium">Sample messages ({draft.sampleMessages.length} of up to {MAX_SAMPLES})</p>
            {draft.sampleMessages.map((m, i) => {
              const c = sampleCheck.perSample[i];
              return (
                <div key={i} className="space-y-1">
                  <Textarea aria-label={`Sample message ${i + 1}`} rows={2} value={m} onChange={(e) => set("sampleMessages", draft.sampleMessages.map((x, j) => (j === i ? e.target.value : x)))} />
                  <p className="text-xs text-muted-foreground">
                    {c?.segments ? `${c.segments} text segment${c.segments === 1 ? "" : "s"}${c.unicode ? " (contains special characters, so segments are shorter)" : ""}` : "Empty"}
                    {c?.problems.length ? <span className="text-amber-700 dark:text-amber-400"> · {c.problems.join(" ")}</span> : null}
                  </p>
                </div>
              );
            })}
            {draft.sampleMessages.length < MAX_SAMPLES ? (
              <Button type="button" variant="outline" size="sm" onClick={() => set("sampleMessages", [...draft.sampleMessages, ""])}>Add a sample</Button>
            ) : null}
          </div>
          <fieldset className="space-y-4">
            <legend className="text-sm font-medium">How people agree to get your texts</legend>
            <Field id="a2p-optin" label="Opt-in method">
              <select id="a2p-optin" className={SELECT} value={draft.optInMethod} onChange={(e) => set("optInMethod", e.target.value as A2pOptInMethod)}>
                <option value="">Choose…</option>
                {A2P_OPT_IN_METHODS.map((o) => (
                  <option key={o.id} value={o.id}>{o.label}</option>
                ))}
              </select>
            </Field>
            <Field id="a2p-optin-desc" label="Describe the opt-in" hint='What they see and agree to, e.g. "Contact form with an unchecked box: I agree to receive texts from … Reply STOP to opt out."'>
              <Textarea id="a2p-optin-desc" rows={3} value={draft.optInDescription} onChange={(e) => set("optInDescription", e.target.value)} />
            </Field>
            <Field id="a2p-optin-url" label="Link to the opt-in (page or screenshot)" hint={draft.optInMethod === "web_form" ? "Required for a web form." : "Optional."}>
              <Input id="a2p-optin-url" value={draft.optInEvidenceUrl} onChange={(e) => set("optInEvidenceUrl", e.target.value)} placeholder="https://" />
            </Field>
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="a2p-privacy" label="Privacy policy link" hint={draft.privacyUrlOk === true ? "Loads ✓" : draft.privacyUrlOk === false ? "Didn't load" : "Not checked yet"}>
              <Input id="a2p-privacy" value={draft.privacyUrl} onChange={(e) => { set("privacyUrl", e.target.value); set("privacyUrlOk", null); set("privacyMentionsMobile", null); }} placeholder="https://" />
            </Field>
            <Field id="a2p-terms" label="Terms of service link" hint={draft.termsUrlOk === true ? "Loads ✓" : draft.termsUrlOk === false ? "Didn't load" : "Not checked yet"}>
              <Input id="a2p-terms" value={draft.termsUrl} onChange={(e) => { set("termsUrl", e.target.value); set("termsUrlOk", null); }} placeholder="https://" />
            </Field>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" variant="outline" size="sm" disabled={!isAdmin || checking || saving} onClick={checkUrls}>
              {checking ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null}Check both links
            </Button>
            <Link href={saPath("/site-health")} className="text-xs text-primary underline underline-offset-2">Privacy and terms in Site Health</Link>
          </div>
          {draft.privacyMentionsMobile === false ? (
            <p className="flex gap-2 rounded-lg border border-amber-300/60 bg-amber-50 p-3 text-sm dark:border-amber-500/30 dark:bg-amber-500/10">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
              Your privacy policy doesn&apos;t say that mobile numbers won&apos;t be shared or sold. Carriers often reject registrations without it. Add a line like: &ldquo;Mobile information will not be shared with third parties for marketing purposes.&rdquo;
            </p>
          ) : null}
          <Missing items={gapFor("campaign")} />
        </div>
      )}

      {current === "review" && (
        <div className="space-y-4">
          {completeness.complete ? (
            <p className="flex items-center gap-1.5 text-sm text-emerald-700 dark:text-emerald-400"><CheckCircle2 className="h-4 w-4" /> Everything carriers need is filled in.</p>
          ) : (
            <div className="space-y-3">
              <p className="text-sm font-medium">Before this can be submitted:</p>
              {completeness.gaps.filter((g) => g.missing.length).map((g) => (
                <div key={g.step} className="rounded-lg border bg-background p-3 text-sm">
                  <button type="button" className="font-medium text-primary underline underline-offset-2" onClick={() => setStep(stepIds.indexOf(g.step) + 1)}>{g.label}</button>
                  <ul className="mt-1 list-disc space-y-0.5 pl-5">{g.missing.map((m) => <li key={m}>{m}</li>)}</ul>
                </div>
              ))}
            </div>
          )}
          <div className="rounded-lg border bg-muted/40 p-3 text-sm">
            <p className="flex items-center gap-1.5 font-medium"><Lock className="h-4 w-4" /> Submitting to carriers isn&apos;t available yet</p>
            <p className="mt-1 text-muted-foreground">
              The next update connects AgentStack to Twilio so this registration is submitted for you and its real status shows here. You&apos;ll see the registration fees (passed through at cost) and confirm them before anything is submitted. Your answers are saved and carry over.
            </p>
          </div>
        </div>
      )}

      {current === "status" && (
        <div className="space-y-2 text-sm">
          <p><span className="font-medium">Status:</span> Not submitted.</p>
          <p className="text-muted-foreground">Nothing has been sent to carriers yet, so there is no carrier status to show. Once submission is available, this step shows the live status from the carrier, including the reason and what to fix if it&apos;s rejected.</p>
        </div>
      )}

      {isAdmin ? (
        <div className="flex flex-wrap gap-2 border-t pt-3">
          <Button type="button" variant="outline" size="sm" disabled={saving} onClick={() => save()}>Save draft</Button>
          {stepIds.indexOf(current as (typeof stepIds)[number]) < A2P_STEPS.length - 1 ? (
            <Button type="button" size="sm" disabled={saving} onClick={() => save(stepIds.indexOf(current as (typeof stepIds)[number]) + 2)}>
              {saving ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null}Save and continue
            </Button>
          ) : null}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">Only a workspace admin can edit the registration.</p>
      )}
    </div>
  );

  return (
    <section className="space-y-3" id="a2p">
      <p className="text-sm text-muted-foreground">
        Carriers require every business that texts customers to register . Your real estate business registers under its own legal identity; AgentStack is only the software. Progress saves as you go.
      </p>
      <GuidedSetupCard
        setup={guided}
        defaultExpanded
        openStep={headerCurrentIndex}
        onOpenStepChange={(i) => setStep(i + 1)}
        renderStepActions={(st) => (st.locked ? null : bodyFor(st.id))}
      />
      <Dialog open={removeConfirmOpen} onOpenChange={(open) => { if (!uploading) setRemoveConfirmOpen(open); }}>
        <DialogContent className="sm:max-w-md" data-testid="confirm-remove-ein-letter">
          <DialogHeader>
            <DialogTitle>Remove the EIN letter?</DialogTitle>
            <DialogDescription>
              This permanently deletes the private file from storage and removes it from this workspace&apos;s registration draft.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setRemoveConfirmOpen(false)} disabled={uploading}>
              Keep file
            </Button>
            <Button type="button" variant="destructive" onClick={removeEinLetter} disabled={uploading}>
              {uploading ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Trash2 className="mr-1 h-4 w-4" />}
              {uploading ? "Removing…" : "Remove file"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
