"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  ExternalLink,
  Loader2,
  MessageCircle,
  MessageSquare,
} from "lucide-react";
import { useSubAccount } from "@/context/sub-account-context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/**
 * Sub-account SMS settings panel.
 *
 * Collapsed-by-default disclosure: an "Enable a dedicated Twilio number"
 * toggle. When ON, reveals a credentials form (Account SID / Auth Token /
 * From Number) + a Save+Test button. On save we POST /api/sub-accounts/[id]/twilio
 * which validates creds with Twilio + best-effort sets the inbound webhook
 * URL on the operator's number.
 *
 * If auto-config of the inbound webhook fails, we surface a copy-button row
 * with the manual URL so the operator can paste it into their Twilio console.
 *
 * Disable flow: DELETE /api/sub-accounts/[id]/twilio sets enabled=false but
 * keeps the creds. Toggling back on is one click.
 */

export function SubAccountSmsSection() {
  const { subAccountId, subAccount, isAdmin } = useSubAccount();
  const cfg = subAccount?.twilioConfig ?? null;

  const [enabled, setEnabled] = useState<boolean>(!!cfg?.enabled);
  const [accountSid, setAccountSid] = useState(cfg?.accountSid ?? "");
  const [authToken, setAuthToken] = useState(""); // never reveal — write-only
  const [fromNumber, setFromNumber] = useState(cfg?.fromNumber ?? "");
  const [saving, setSaving] = useState(false);
  const [disabling, setDisabling] = useState(false);
  const [lastResult, setLastResult] = useState<{
    inboundWebhookConfigured: boolean;
    inboundWebhookError: string | null;
    friendlyName: string | null;
  } | null>(null);

  // WhatsApp sender (reuses the Twilio creds above; only the sending number
  // + sandbox flag differ). Managed via /api/sub-accounts/[id]/twilio/whatsapp.
  const [waNumber, setWaNumber] = useState(cfg?.whatsappFromNumber ?? "");
  const [waSandbox, setWaSandbox] = useState(!!cfg?.whatsappSandbox);
  const [waSaving, setWaSaving] = useState(false);
  const [waRemoving, setWaRemoving] = useState(false);
  const [waResult, setWaResult] = useState<{
    inboundWebhookConfigured: boolean;
    inboundWebhookError: string | null;
  } | null>(null);

  // Re-sync local state when the snapshot lands or the user navigates between
  // sub-accounts.
  useEffect(() => {
    setEnabled(!!cfg?.enabled);
    setAccountSid(cfg?.accountSid ?? "");
    setFromNumber(cfg?.fromNumber ?? "");
    setAuthToken("");
    setWaNumber(cfg?.whatsappFromNumber ?? "");
    setWaSandbox(!!cfg?.whatsappSandbox);
  }, [
    cfg?.enabled,
    cfg?.accountSid,
    cfg?.fromNumber,
    cfg?.whatsappFromNumber,
    cfg?.whatsappSandbox,
    subAccountId,
  ]);

  const webhookUrl = useMemo(() => {
    const base =
      typeof window !== "undefined"
        ? window.location.origin
        : (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "");
    return `${base}/api/webhooks/twilio/inbound`;
  }, []);

  const whatsappWebhookUrl = useMemo(() => {
    const base =
      typeof window !== "undefined"
        ? window.location.origin
        : (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "");
    return `${base}/api/webhooks/twilio/whatsapp/inbound`;
  }, []);

  if (!isAdmin) return null;

  const isExistingConfig = !!cfg && !!cfg.accountSid;

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch(`/api/sub-accounts/${subAccountId}/twilio`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          accountSid: accountSid.trim(),
          authToken: authToken.trim(),
          fromNumber: fromNumber.trim(),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        friendlyName?: string | null;
        inboundWebhookConfigured?: boolean;
        inboundWebhookError?: string | null;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error ?? "Failed to save Twilio config.");
      }
      setLastResult({
        friendlyName: data.friendlyName ?? null,
        inboundWebhookConfigured: !!data.inboundWebhookConfigured,
        inboundWebhookError: data.inboundWebhookError ?? null,
      });
      setAuthToken("");
      toast.success("Twilio connected. Dedicated SMS is live.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDisable() {
    if (
      !confirm(
        "Turn off this workspace's phone number? It will stop sending and receiving texts, because there is no shared number to fall back to. Your Twilio details stay saved so you can turn it back on in one click.",
      )
    ) {
      return;
    }
    setDisabling(true);
    try {
      const res = await fetch(`/api/sub-accounts/${subAccountId}/twilio`, {
        method: "DELETE",
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error ?? "Failed to disable.");
      }
      setEnabled(false);
      toast.success("Phone number turned off. This workspace can't send texts until it's turned back on.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to disable.");
    } finally {
      setDisabling(false);
    }
  }

  function copyWebhook() {
    void navigator.clipboard.writeText(webhookUrl);
    toast.success("Webhook URL copied. Paste into Twilio's number config.");
  }

  async function handleSaveWhatsapp() {
    setWaSaving(true);
    try {
      const res = await fetch(
        `/api/sub-accounts/${subAccountId}/twilio/whatsapp`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            whatsappFromNumber: waNumber.trim(),
            sandbox: waSandbox,
          }),
        },
      );
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        inboundWebhookConfigured?: boolean;
        inboundWebhookError?: string | null;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error ?? "Failed to save WhatsApp sender.");
      }
      setWaResult({
        inboundWebhookConfigured: !!data.inboundWebhookConfigured,
        inboundWebhookError: data.inboundWebhookError ?? null,
      });
      toast.success("WhatsApp sender saved.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save.");
    } finally {
      setWaSaving(false);
    }
  }

  async function handleRemoveWhatsapp() {
    if (
      !confirm(
        "Remove the WhatsApp sender for this sub-account? The WhatsApp AI channel will go silent. Your Twilio creds and SMS config stay intact.",
      )
    ) {
      return;
    }
    setWaRemoving(true);
    try {
      const res = await fetch(
        `/api/sub-accounts/${subAccountId}/twilio/whatsapp`,
        { method: "DELETE" },
      );
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error ?? "Failed to remove.");
      }
      setWaNumber("");
      setWaSandbox(false);
      setWaResult(null);
      toast.success("WhatsApp sender removed.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to remove.");
    } finally {
      setWaRemoving(false);
    }
  }

  function copyWhatsappWebhook() {
    void navigator.clipboard.writeText(whatsappWebhookUrl);
    toast.success("WhatsApp webhook URL copied.");
  }

  return (
    <section id="sms-connection" className="scroll-mt-6 rounded-2xl border bg-card p-6">
      <header className="mb-4 flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-violet-500/10 text-violet-600 dark:text-violet-400">
          <MessageSquare className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold">SMS</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Text messages send from this workspace&apos;s own phone number,
            and replies land in a chat thread on each contact profile. There
            is no shared number: until this workspace has its own, it can&apos;t
            send texts.
          </p>
        </div>
      </header>

      {!isExistingConfig && (
        <div className="mb-4 rounded-xl border border-violet-200 bg-violet-50/60 p-4 dark:border-violet-900/50 dark:bg-violet-950/20">
          <p className="text-sm font-semibold">Need a Twilio account first?</p>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            AgentStack can connect an account you already own. Twilio handles
            account creation, email/phone verification, and number setup on its
            side.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              render={
                <a
                  href="https://www.twilio.com/try-twilio"
                  target="_blank"
                  rel="noreferrer"
                />
              }
            >
              Create Twilio account
              <ExternalLink className="ml-1.5 h-3.5 w-3.5" />
            </Button>
            <span className="text-[11px] text-muted-foreground">
              After signup: verify email + phone, open Messaging, then return here with your Account SID, Auth Token, and Twilio number.
            </span>
          </div>
        </div>
      )}

  <label className="flex items-start gap-3 rounded-lg border bg-background p-3">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(e) => setEnabled(e.target.checked)}
          disabled={saving || disabling}
          className="mt-0.5 h-4 w-4 cursor-pointer"
        />
        <div>
          <p className="text-sm font-medium">
            Use a dedicated Twilio number for this sub-account
          </p>
          <p className="text-xs text-muted-foreground">
            When on, outbound sends use the credentials below and inbound
            replies are routed to a chat thread on each contact.
          </p>
        </div>
      </label>

      {enabled && (
        <form onSubmit={handleSave} className="mt-4 space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="twilio-sid">Account SID</Label>
              <Input
                id="twilio-sid"
                value={accountSid}
                onChange={(e) => setAccountSid(e.target.value)}
                placeholder="AC…"
                autoComplete="off"
                spellCheck={false}
              />
              <p className="text-[11px] text-muted-foreground">
                Twilio Console → Account Info.
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="twilio-token">Auth Token</Label>
              <Input
                id="twilio-token"
                type="password"
                value={authToken}
                onChange={(e) => setAuthToken(e.target.value)}
                placeholder={
                  isExistingConfig ? "•••••••••••••• (leave blank to keep)" : ""
                }
                autoComplete="off"
                spellCheck={false}
              />
              <p className="text-[11px] text-muted-foreground">
                Stored securely and never shown again.
                {isExistingConfig
                  ? " Leave blank to keep the token you saved before."
                  : ""}
              </p>
            </div>
            <div className="sm:col-span-2 space-y-1.5">
              <Label htmlFor="twilio-from">From Number</Label>
              <Input
                id="twilio-from"
                value={fromNumber}
                onChange={(e) => setFromNumber(e.target.value)}
                placeholder="+15551234567"
                autoComplete="off"
                spellCheck={false}
              />
              <p className="text-[11px] text-muted-foreground">
                E.164 format. Must be a number this Twilio account owns.
              </p>
            </div>
          </div>

          <div className="rounded-lg border bg-muted/30 p-3 text-xs text-muted-foreground">
            <p className="font-medium text-foreground">
              Inbound webhook URL
            </p>
            <p className="mt-1">
              On save, we automatically point this number&apos;s inbound
              webhook here. If that fails (Twilio account permissions, etc.)
              paste this URL into the number&apos;s &ldquo;A MESSAGE COMES
              IN&rdquo; setting in the Twilio console:
            </p>
            <div className="mt-2 flex items-center gap-2">
              <code className="flex-1 truncate rounded bg-background px-2 py-1.5 text-[11px]">
                {webhookUrl}
              </code>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={copyWebhook}
              >
                <Copy className="mr-1 h-3 w-3" />
                Copy
              </Button>
            </div>
          </div>

          {lastResult && (
            <div
              className={
                lastResult.inboundWebhookConfigured
                  ? "rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 text-sm"
                  : "rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm"
              }
            >
              {lastResult.inboundWebhookConfigured ? (
                <p className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="h-4 w-4" />
                  Connected
                  {lastResult.friendlyName
                    ? ` — ${lastResult.friendlyName}`
                    : ""}
                  . Inbound webhook configured automatically.
                </p>
              ) : (
                <p className="flex items-start gap-2 text-amber-700 dark:text-amber-400">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    Saved, but couldn&apos;t auto-configure the inbound
                    webhook:{" "}
                    {lastResult.inboundWebhookError ?? "unknown error"}.
                    Configure it manually using the URL above.
                  </span>
                </p>
              )}
            </div>
          )}

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-[11px] text-muted-foreground">
              Saving validates the credentials with Twilio before they go live.
            </p>
            <div className="flex gap-2">
              {isExistingConfig && cfg?.enabled && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={disabling || saving}
                  onClick={handleDisable}
                >
                  {disabling ? (
                    <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                  ) : null}
                  Disable
                </Button>
              )}
              <Button type="submit" size="sm" disabled={saving}>
                {saving ? (
                  <>
                    <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                    Saving…
                  </>
                ) : (
                  "Save & test"
                )}
              </Button>
            </div>
          </div>
        </form>
      )}

      {isExistingConfig && cfg?.enabled && (
        <div className="mt-6 rounded-lg border bg-background p-4">
          <div className="flex items-start gap-3">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-green-500/10 text-green-600 dark:text-green-400">
              <MessageCircle className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="text-sm font-semibold">WhatsApp sender</h3>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Reuses the Twilio credentials above. Add the WhatsApp sender
                number registered to your Twilio WhatsApp Business sender, then
                enable the WhatsApp AI channel under AI Agents → WhatsApp.
                Testing before your sender is approved? Use the sandbox.
              </p>
            </div>
          </div>

          <label className="mt-3 flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={waSandbox}
              onChange={(e) => setWaSandbox(e.target.checked)}
              disabled={waSaving || waRemoving}
              className="h-3.5 w-3.5 cursor-pointer"
            />
            <span>
              Use the Twilio WhatsApp Sandbox (shared number{" "}
              <code className="text-[11px]">+14155238886</code> — for testing)
            </span>
          </label>

          {!waSandbox && (
            <div className="mt-3 space-y-1.5">
              <Label htmlFor="wa-from">WhatsApp sender number</Label>
              <Input
                id="wa-from"
                value={waNumber}
                onChange={(e) => setWaNumber(e.target.value)}
                placeholder="+15551234567"
                autoComplete="off"
                spellCheck={false}
              />
              <p className="text-[11px] text-muted-foreground">
                E.164. The number registered to your Twilio WhatsApp sender /
                WABA.
              </p>
            </div>
          )}

          <div className="mt-3 rounded-lg border bg-muted/30 p-3 text-xs text-muted-foreground">
            <p className="font-medium text-foreground">
              Inbound webhook URL
            </p>
            <p className="mt-1">
              On save we point the sender&apos;s inbound webhook here. In
              sandbox mode, set this manually under Twilio → Messaging → Try it
              out → WhatsApp sandbox settings:
            </p>
            <div className="mt-2 flex items-center gap-2">
              <code className="flex-1 truncate rounded bg-background px-2 py-1.5 text-[11px]">
                {whatsappWebhookUrl}
              </code>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={copyWhatsappWebhook}
              >
                <Copy className="mr-1 h-3 w-3" />
                Copy
              </Button>
            </div>
          </div>

          {waResult && (
            <div
              className={
                waResult.inboundWebhookConfigured
                  ? "mt-3 rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 text-sm"
                  : "mt-3 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm"
              }
            >
              {waResult.inboundWebhookConfigured ? (
                <p className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="h-4 w-4" />
                  Saved. Inbound webhook configured automatically.
                </p>
              ) : (
                <p className="flex items-start gap-2 text-amber-700 dark:text-amber-400">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    Saved, but the inbound webhook needs manual config:{" "}
                    {waResult.inboundWebhookError ?? "unknown error"}. Use the
                    URL above.
                  </span>
                </p>
              )}
            </div>
          )}

          <div className="mt-3 flex justify-end gap-2">
            {cfg?.whatsappFromNumber && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={waSaving || waRemoving}
                onClick={handleRemoveWhatsapp}
              >
                {waRemoving ? (
                  <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                ) : null}
                Remove
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              disabled={waSaving || (!waSandbox && !waNumber.trim())}
              onClick={handleSaveWhatsapp}
            >
              {waSaving ? (
                <>
                  <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                  Saving…
                </>
              ) : (
                "Save WhatsApp sender"
              )}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
