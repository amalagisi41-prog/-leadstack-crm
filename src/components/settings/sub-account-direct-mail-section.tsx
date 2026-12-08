"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, Copy, Loader2, Mail } from "lucide-react";
import { useSubAccount } from "@/context/sub-account-context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { dmFetch } from "@/components/direct-mail/dm-api";
import { DirectMailSetupChecklist, DirectMailZackOffer } from "@/components/direct-mail/setup-checklist";
import type { DmSetupProgress } from "@/lib/direct-mail/setup-guide";
import type { DirectMailConfig, LobTier, MailAddress } from "@/types/direct-mail";

/**
 * Settings → Direct Mail: connect the workspace's OWN Lob account.
 *
 * Self-gating: renders nothing unless the caller is an admin AND the agency
 * turned Direct Mail on for this workspace (pilot-gated server-side).
 *
 * Plain-language model: mail is printed, mailed, and BILLED by Lob on this
 * workspace's own Lob account. AgentStack never marks it up and never bills
 * for it.
 */
export function SubAccountDirectMailSection() {
  const { subAccountId, subAccount, isAdmin } = useSubAccount();
  const enabled = subAccount?.directMailEnabledByAgency === true;
  const [config, setConfig] = useState<DirectMailConfig | null>(null);
  const [webhookUrl, setWebhookUrl] = useState("");
  const [events, setEvents] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    testApiKey: "",
    liveApiKey: "",
    testWebhookSecret: "",
    liveWebhookSecret: "",
  });
  const [tier, setTier] = useState<LobTier>("developer");
  const [sender, setSender] = useState<MailAddress>({ name: "", company: "", line1: "", line2: "", city: "", state: "", zip: "" });
  // Bumped after every save attempt (success or failure) so the checklist
  // re-reads the real state, including a just-recorded failure.
  const [savedVersion, setSavedVersion] = useState(0);
  const [setup, setSetup] = useState<DmSetupProgress | null>(null);
  const detailsRef = useRef<HTMLDetailsElement>(null);
  // A step's "go to the field" link (#dm-keys, #dm-webhook, #dm-sender) opens the details panel.
  useEffect(() => {
    const openForHash = () => {
      const h = window.location.hash;
      if (!h.startsWith("#dm-") || !detailsRef.current) return;
      detailsRef.current.open = true;
      document.getElementById(h.slice(1))?.scrollIntoView({ behavior: "smooth", block: "start" });
    };
    openForHash();
    window.addEventListener("hashchange", openForHash);
    return () => window.removeEventListener("hashchange", openForHash);
  }, [config]);

  const load = useCallback(async () => {
    try {
      const d = await dmFetch<{ config: DirectMailConfig; webhookUrl: string; webhookEvents: string[] }>(
        `/api/sub-accounts/${subAccountId}/direct-mail/connection`,
      );
      setConfig(d.config);
      setWebhookUrl(d.webhookUrl);
      setEvents(d.webhookEvents);
      setTier(d.config.tier);
      if (d.config.sender) setSender({ ...d.config.sender, company: d.config.sender.company ?? "", line2: d.config.sender.line2 ?? "" });
    } catch {
      /* gate off or not admin — section stays hidden */
    }
  }, [subAccountId]);

  useEffect(() => {
    if (isAdmin && enabled) void load();
  }, [isAdmin, enabled, load]);

  // Deep links from Zack and the checklist (#dm-keys, #dm-webhook, #dm-sender)
  // land on content that loads after the page, so scroll once it exists.
  useEffect(() => {
    if (!config) return;
    const hash = window.location.hash;
    if (/^#(dm-[a-z]+|direct-mail)$/.test(hash)) document.querySelector(hash)?.scrollIntoView({ block: "center" });
  }, [config]);

  if (!isAdmin || !enabled || !config) return null;

  async function save() {
    setBusy(true);
    try {
      await dmFetch(`/api/sub-accounts/${subAccountId}/direct-mail/connection`, {
        method: "POST",
        body: { ...form, tier, sender: sender.line1 || sender.name ? sender : undefined },
      });
      setForm({ testApiKey: "", liveApiKey: "", testWebhookSecret: "", liveWebhookSecret: "" });
      toast.success("Direct Mail settings saved.");
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setSavedVersion((v) => v + 1);
      setBusy(false);
    }
  }

  async function disconnect() {
    if (!window.confirm("Remove the Lob keys from this workspace? Campaign history is kept.")) return;
    setBusy(true);
    try {
      await dmFetch(`/api/sub-accounts/${subAccountId}/direct-mail/connection`, { method: "DELETE" });
      toast.success("Lob disconnected.");
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not disconnect.");
    } finally {
      setBusy(false);
    }
  }

  const field = (k: keyof typeof form, label: string, placeholder: string, saved: string | null | boolean) => (
    <div className="space-y-1">
      <Label htmlFor={`dm-${k}`}>{label}</Label>
      <Input
        id={`dm-${k}`}
        type="password"
        autoComplete="off"
        value={form[k]}
        placeholder={saved ? (typeof saved === "string" ? `Saved — ends in ${saved}` : "Saved") : placeholder}
        onChange={(e) => setForm({ ...form, [k]: e.target.value })}
      />
    </div>
  );

  const s = (k: keyof MailAddress, label: string, cls = "") => (
    <div className={`space-y-1 ${cls}`}>
      <Label htmlFor={`dm-s-${k}`}>{label}</Label>
      <Input id={`dm-s-${k}`} value={sender[k] ?? ""} onChange={(e) => setSender({ ...sender, [k]: e.target.value })} />
    </div>
  );

  return (
    <section className="rounded-2xl border bg-card p-6">
      <header className="mb-4 flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-500/10 text-amber-600">
          <Mail className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold">Direct Mail <span className="ml-1 rounded bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">Pilot</span></h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Fulfilled by Lob. Postcards and letters are printed, mailed, and billed by Lob on{" "}
            <strong>your own Lob account</strong>. Lob charges you directly; we never add a markup or bill you for mail.
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            Direct Mail mails through your own Lob account. If you use another mail service today, it stays separate — there&apos;s no import or connection for other vendors.
          </p>
        </div>
        {config.connected && (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600">
            <CheckCircle2 className="h-3.5 w-3.5" /> Connected
          </span>
        )}
      </header>

      <div className="mb-6 space-y-3">
        {(!config.connected || setup?.hasFailure) && <DirectMailZackOffer />}
        <DirectMailSetupChecklist subAccountId={subAccountId} isAdmin={isAdmin} refreshKey={savedVersion} onProgress={setSetup} />
      </div>

      <details ref={detailsRef} className="group rounded-xl border px-5 py-4" data-testid="dm-connection-details">
        <summary className="cursor-pointer text-sm font-medium">Connection details — keys, webhook, plan, return address</summary>
      <ul className="mt-4 space-y-5 text-sm">

        <li id="dm-keys" className="scroll-mt-24 space-y-2">
          <p className="font-medium">Lob secret API keys (in Lob: Settings → API Keys → &quot;Secret API Keys&quot;, not Publishable)</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {field("testApiKey", "Test secret key", "test_…", config.testKeyLast4)}
            {field("liveApiKey", "Live secret key (optional until your first real send)", "live_…", config.liveKeyLast4)}
          </div>
          <p className="text-xs text-muted-foreground">Keys are checked with Lob, then stored server-side only. You&apos;ll only ever see the last 4 characters.</p>
        </li>

        <li id="dm-webhook" className="scroll-mt-24 space-y-2">
          <p className="font-medium">Webhook (delivery updates)</p>
          <p className="text-muted-foreground">
            In Lob, open Webhooks, choose the Test tab (and later Live; not Debugger), click Create, paste this URL into the Webhook URL field, and select the events below. Then paste that webhook&apos;s signing secret here. Lob doesn&apos;t let apps create webhooks for you.
          </p>
          <div className="flex items-center gap-2">
            <Input readOnly value={webhookUrl} className="font-mono text-xs" />
            <Button type="button" variant="outline" size="sm" onClick={() => void navigator.clipboard.writeText(webhookUrl).then(() => toast.success("Copied"))}>
              <Copy className="h-3.5 w-3.5" />
            </Button>
          </div>
          <details className="text-xs text-muted-foreground">
            <summary className="cursor-pointer">Events to select ({events.length})</summary>
            <p className="mt-1 font-mono leading-relaxed">{events.join(", ")}</p>
          </details>
          <div className="grid gap-3 sm:grid-cols-2">
            {field("testWebhookSecret", "Test webhook signing secret", "From the webhook's Details page", config.testWebhookSecretSet)}
            {field("liveWebhookSecret", "Live webhook signing secret", "From the webhook's Details page", config.liveWebhookSecretSet)}
          </div>
          <p className="text-xs text-muted-foreground">
            {config.webhookVerifiedAt ? "Lob events are arriving and verified." : "Not verified yet. This flips once the first signed event arrives."}
          </p>
        </li>

        <li className="space-y-2">
          <p className="font-medium">Your Lob plan</p>
          <select className="h-9 rounded-md border bg-background px-2 text-sm" value={tier} onChange={(e) => setTier(e.target.value as LobTier)}>
            <option value="developer">Developer (free)</option>
            <option value="startup">Startup</option>
            <option value="growth">Growth</option>
            <option value="enterprise">Enterprise</option>
          </select>
          <p className="text-xs text-muted-foreground">Used for pricing and mailing caps. Change plans in your own Lob account; we never change it for you.</p>
        </li>

        <li id="dm-sender" className="scroll-mt-24 space-y-2">
          <p className="font-medium">Return address on every piece (your business, not ours)</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {s("name", "Name (agent or team)")}
            {s("company", "Brokerage")}
            {s("line1", "Street", "sm:col-span-2")}
            {s("line2", "Suite / unit")}
            {s("city", "City")}
            {s("state", "State (2 letters)")}
            {s("zip", "ZIP")}
          </div>
        </li>
      </ul>
      </details>

      <div className="mt-6 flex flex-wrap gap-2">
        <Button onClick={() => void save()} disabled={busy}>
          {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Save
        </Button>
        {config.connected && (
          <Button variant="outline" onClick={() => void disconnect()} disabled={busy}>
            Disconnect Lob
          </Button>
        )}
      </div>
    </section>
  );
}
