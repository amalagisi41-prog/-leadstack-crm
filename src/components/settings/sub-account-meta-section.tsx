"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  CheckCircle2,
  Instagram,
  Loader2,
  MessagesSquare,
  XCircle,
} from "lucide-react";
import { useSubAccount } from "@/context/sub-account-context";
import { metaCanInbox, metaCanPublish, metaPermissionLabel } from "@/lib/comms/meta-capabilities";
import { Button } from "@/components/ui/button";

/**
 * Sub-account Facebook Messenger + Instagram DM settings panel (preview).
 *
 * Gate-driven: renders NOTHING unless the caller is a sub-account admin AND the
 * agency has flipped `metaInboxEnabledByAgency` on. That's the contract — the
 * feature stays invisible in every sub-account until the agency unlocks it.
 *
 * When unlocked it shows either a "Connect" entry point (full-page redirect to
 * the OAuth start route) or the connected Page / IG handle with a Disconnect
 * button, the permissions Meta actually granted, and — when Facebook returned
 * several Pages — a chooser. The admin never sees app IDs, secrets or URIs:
 * the one-time Meta app setup lives on the agency's Settings page.
 */

const STATUS_MESSAGES: Record<
  string,
  { ok: boolean; text: string }
> = {
  connected: { ok: true, text: "Facebook + Instagram connected." },
  choose_page: { ok: true, text: "Signed in with Facebook. Choose the Page this workspace should use." },
  connected_no_sub: {
    ok: false,
    text: "Connected, but the page webhook subscription failed — try Disconnect then Connect again.",
  },
  cancelled: { ok: false, text: "Connection cancelled." },
  bad_state: {
    ok: false,
    text: "That Facebook sign-in couldn't be verified (it may have expired). Click Connect Facebook & Instagram to start again.",
  },
  not_configured: {
    ok: false,
    text: "Facebook & Instagram isn't set up on AgentStack yet. Your agency owner can tell you when it's ready.",
  },
  gate_off: { ok: false, text: "This feature is locked by your agency." },
  no_pages: {
    ok: false,
    text: "Facebook didn't share any Pages. Click Connect again and, on Facebook, tick the Page you want to use.",
  },
  error: { ok: false, text: "Couldn't connect to Meta. Please try again." },
};

export function SubAccountMetaSection() {
  const { subAccountId, subAccount, isAdmin } = useSubAccount();
  const inboxOn = subAccount?.metaInboxEnabledByAgency === true;
  const socialOn = subAccount?.socialPlannerEnabledByAgency === true;
  const gateOn = inboxOn || socialOn;
  const cfg = subAccount?.metaConfig ?? null;
  const [disconnecting, setDisconnecting] = useState(false);

  // Surface the ?meta=… status the connect/callback routes redirect back with,
  // then strip it from the URL so a refresh doesn't re-toast.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const status = params.get("meta");
    if (!status) return;
    const msg = STATUS_MESSAGES[status];
    if (msg) {
      if (msg.ok) toast.success(msg.text);
      else toast.error(msg.text);
    }
    params.delete("meta");
    const qs = params.toString();
    window.history.replaceState(
      {},
      "",
      `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`,
    );
  }, []);

  const [pending, setPending] = useState<{ id: string; name: string; instagramUsername: string | null }[] | null>(null);
  const [choosing, setChoosing] = useState<string | null>(null);

  const loadPending = useCallback(async () => {
    const res = await fetch(`/api/sub-accounts/${subAccountId}/meta/pages`);
    const data = (await res.json().catch(() => ({}))) as { pages?: { id: string; name: string; instagramUsername: string | null }[] };
    setPending(data.pages && data.pages.length ? data.pages : null);
  }, [subAccountId]);

  useEffect(() => {
    if (!subAccountId || subAccount?.metaConfig?.connected) return;
    void loadPending();
  }, [subAccountId, subAccount?.metaConfig?.connected, loadPending]);

  async function choosePage(pageId: string) {
    setChoosing(pageId);
    try {
      const res = await fetch(`/api/sub-accounts/${subAccountId}/meta/pages`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ pageId }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; subscribed?: boolean; error?: string };
      if (!res.ok || !data.ok) throw new Error(data.error ?? "Couldn't connect that Page.");
      setPending(null);
      toast.success(data.subscribed === false ? STATUS_MESSAGES.connected_no_sub.text : STATUS_MESSAGES.connected.text);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't connect that Page.");
      void loadPending();
    } finally {
      setChoosing(null);
    }
  }

  // Gate: invisible unless admin + at least one Meta feature enabled.
  if (!isAdmin || !gateOn) return null;

  const canInbox = metaCanInbox(cfg);
  const canPublish = metaCanPublish(cfg);

  function handleConnect() {
    // Full-page nav so the OAuth redirect chain works.
    window.location.href = `/api/sub-accounts/${subAccountId}/meta/connect`;
  }

  async function handleDisconnect() {
    if (
      !confirm(
        "Disconnect Facebook + Instagram for this sub-account? This removes the shared connection — Messenger/IG DMs stop landing in the inbox AND the Social Planner can no longer publish. Message history + scheduled posts are kept; you can reconnect anytime.",
      )
    ) {
      return;
    }
    setDisconnecting(true);
    try {
      const res = await fetch(`/api/sub-accounts/${subAccountId}/meta`, {
        method: "DELETE",
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error ?? "Failed to disconnect.");
      }
      toast.success("Facebook + Instagram disconnected.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to disconnect.");
    } finally {
      setDisconnecting(false);
    }
  }

  const connected = !!cfg?.connected;
  const needsReconnect = !!cfg?.needsReconnect;

  return (
    <section id="meta-connection" className="scroll-mt-6 rounded-2xl border bg-card p-6">
      <header className="mb-4 flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-pink-500/10 text-pink-600 dark:text-pink-400">
          <MessagesSquare className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-semibold">Facebook &amp; Instagram</h2>
            <span className="rounded-full bg-pink-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-pink-600 dark:text-pink-400">
              Preview
            </span>
          </div>
          <p className="mt-0.5 text-sm text-muted-foreground">
            One connection for everything Meta on this sub-account. Connect a
            Facebook Page (and its linked Instagram business account) to power
            {inboxOn && " the unified inbox (Messenger + IG DMs)"}
            {inboxOn && socialOn && " and"}
            {socialOn && " the Social Planner (scheduled posts)"}. This is the
            single place to connect, reconnect, or disconnect.
          </p>
        </div>
      </header>

      {connected ? (
        <div className="rounded-lg border bg-background p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <p className="flex items-center gap-2 text-sm font-medium">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                {cfg?.pageName || "Facebook Page"}
              </p>
              {cfg?.instagramUsername ? (
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Instagram className="h-3.5 w-3.5" />@{cfg.instagramUsername}
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">
                  No Instagram business account linked to this Page.
                </p>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleConnect}
                title="Re-authorise (refreshes the token + permissions)"
              >
                Reconnect
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={disconnecting}
                onClick={handleDisconnect}
              >
                {disconnecting ? (
                  <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                ) : null}
                Disconnect
              </Button>
            </div>
          </div>

          {needsReconnect && (
            <p className="mt-3 flex items-start gap-1.5 rounded-md border border-amber-500/30 bg-amber-500/10 p-2 text-[11px] text-amber-800 dark:text-amber-400">
              <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
              <span>
                This connection needs to be refreshed — Meta stopped renewing
                the access token automatically. Click Reconnect above to
                restore Messenger/IG DMs and Social Planner posting.
              </span>
            </p>
          )}

          {/* Capability badges — what THIS token can actually do, per feature
              gate. Prevents a connection made for one feature from looking
              ready for the other. */}
          <div className="mt-3 flex flex-wrap gap-2 border-t pt-3">
            {inboxOn && <CapabilityBadge label="Inbox" ok={canInbox} />}
            {socialOn && <CapabilityBadge label="Posting" ok={canPublish} />}
          </div>
          {cfg?.grantedScopes && (
            <div className="mt-3 text-[11px] text-muted-foreground">
              <p className="font-medium text-foreground">What Facebook approved</p>
              <ul className="mt-1 space-y-0.5">
                {cfg.grantedScopes.map((s) => (
                  <li key={s} className="flex items-center gap-1.5">
                    <CheckCircle2 className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                    {metaPermissionLabel(s)}
                  </li>
                ))}
                {(cfg.declinedScopes ?? []).map((s) => (
                  <li key={s} className="flex items-center gap-1.5 text-amber-700 dark:text-amber-400">
                    <XCircle className="h-3 w-3" />
                    {metaPermissionLabel(s)} — not approved
                  </li>
                ))}
              </ul>
            </div>
          )}
          {socialOn && !canPublish && (
            <p className="mt-2 flex items-start gap-1.5 text-[11px] text-amber-700 dark:text-amber-400">
              <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
              <span>
                Posting permission isn&apos;t granted on this connection. Click
                Reconnect and approve posting access so the Social Planner can
                publish.
              </span>
            </p>
          )}
        </div>
      ) : pending ? (
        <div className="rounded-lg border bg-background p-4">
          <p className="text-sm font-medium">Choose your Facebook Page</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Facebook shared more than one Page. Pick the one this workspace should use — you can switch later with Reconnect.
          </p>
          <div className="mt-3 space-y-2">
            {pending.map((p) => (
              <div key={p.id} className="flex items-center justify-between gap-3 rounded-md border p-2.5">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{p.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {p.instagramUsername ? `Instagram @${p.instagramUsername}` : "No Instagram account linked"}
                  </p>
                </div>
                <Button type="button" size="sm" disabled={!!choosing} onClick={() => choosePage(p.id)}>
                  {choosing === p.id ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : null}
                  Use this Page
                </Button>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="rounded-lg border bg-background p-4">
          <p className="text-sm font-medium">Not connected</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Connect your Facebook Page to enable
            {inboxOn && " the inbox"}
            {inboxOn && socialOn && " and"}
            {socialOn && " Social Planner posting"}. You&apos;ll be sent to
            Facebook to sign in, choose your Page and approve access.
          </p>
          <div className="mt-3">
            <Button type="button" size="sm" onClick={handleConnect}>
              Connect Facebook &amp; Instagram
            </Button>
          </div>
        </div>
      )}

      <p className="mt-3 flex items-start gap-1.5 text-[11px] text-muted-foreground">
        <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
        <span>
          Preview — until Meta finishes reviewing AgentStack&apos;s app, only people your agency has added as testers can connect.
        </span>
      </p>
    </section>
  );
}

function CapabilityBadge({ label, ok }: { label: string; ok: boolean }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
        ok
          ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
          : "bg-amber-500/10 text-amber-700 dark:text-amber-400"
      }`}
    >
      {ok ? (
        <CheckCircle2 className="h-3 w-3" />
      ) : (
        <XCircle className="h-3 w-3" />
      )}
      {label}
      {ok ? " enabled" : " not granted"}
    </span>
  );
}
