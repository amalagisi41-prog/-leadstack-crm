"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Loader2, MessagesSquare, Lock } from "lucide-react";
import { useSubAccount } from "@/context/sub-account-context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { AiAgentProfile, AiChannelConfig } from "@/types/ai";

/**
 * Messenger + Instagram operational settings. Mirrors the SMS channel — the
 * persona, hours, and default escalation rules live on the Agent Profile
 * (Overview); this page only configures channel-level concerns.
 *
 * Three gates beyond SMS:
 *   - Agency gate (`metaInboxEnabledByAgency`): when off, the whole channel is
 *     locked — only the agency owner can flip it from the agency Manage dialog.
 *   - Connection: the workspace's own Facebook Page (and linked Instagram)
 *     must be connected under Workspace Settings → Facebook & Instagram.
 *   - Persona: same as every channel — a non-empty persona prompt is required.
 */
export function MetaChannelSection() {
  const { subAccountId, subAccount, isAdmin } = useSubAccount();

  const [profile, setProfile] = useState<AiAgentProfile | null>(null);
  const [config, setConfig] = useState<AiChannelConfig | null>(null);
  const [loaded, setLoaded] = useState(false);

  const [enabled, setEnabled] = useState(false);
  const [contextCount, setContextCount] = useState(10);
  const [modelOverride, setModelOverride] = useState("");
  const [overrideKeywords, setOverrideKeywords] = useState(false);
  const [keywordsText, setKeywordsText] = useState("");
  const [overrideEmail, setOverrideEmail] = useState(false);
  const [notifyEmail, setNotifyEmail] = useState("");

  const [saving, setSaving] = useState(false);

  const agencyEnabled = subAccount?.metaInboxEnabledByAgency === true;

  const hydrate = useCallback(async () => {
    setLoaded(false);
    try {
      const [profileRes, channelRes] = await Promise.all([
        fetch(`/api/sub-accounts/${subAccountId}/ai-agent/profile`),
        fetch(`/api/sub-accounts/${subAccountId}/ai-agent/channels/meta`),
      ]);
      const profileData = (await profileRes.json()) as {
        profile: AiAgentProfile | null;
      };
      const channelData = (await channelRes.json()) as {
        config: AiChannelConfig | null;
      };
      setProfile(profileData.profile);
      setConfig(channelData.config);

      if (channelData.config) {
        setEnabled(channelData.config.enabled);
        setContextCount(channelData.config.contextMessageCount);
        setModelOverride(channelData.config.modelOverride ?? "");
        setOverrideKeywords(
          channelData.config.escalationKeywordsOverride !== null
        );
        setKeywordsText(
          (channelData.config.escalationKeywordsOverride ?? []).join(", ")
        );
        setOverrideEmail(
          channelData.config.escalationNotifyEmailOverride !== null
        );
        setNotifyEmail(channelData.config.escalationNotifyEmailOverride ?? "");
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Unknown error";
      toast.error(`Couldn't load Messenger & Instagram config: ${msg}`);
    } finally {
      setLoaded(true);
    }
  }, [subAccountId]);

  useEffect(() => {
    if (!isAdmin) return;
    void hydrate();
  }, [isAdmin, hydrate]);

  const totalTokens = useMemo(
    () => config?.totalTokensUsed ?? 0,
    [config?.totalTokensUsed]
  );

  if (!isAdmin) return null;

  const metaConnected = subAccount?.metaConfig?.connected === true && subAccount?.metaConfig?.needsReconnect !== true;
  const profileReady = !!profile?.systemPrompt?.trim();

  // Agency gate locked state — mirrors the email-domain section's locked card.
  if (!agencyEnabled) {
    return (
      <section className="bg-card rounded-2xl border p-6">
        <div className="flex items-start gap-3">
          <span className="bg-muted text-muted-foreground flex h-9 w-9 items-center justify-center rounded-lg">
            <Lock className="h-4 w-4" />
          </span>
          <div>
            <h2 className="text-base font-semibold">Messenger &amp; Instagram channel</h2>
            <p className="text-muted-foreground mt-1 text-sm">
              Messenger &amp; Instagram are locked for this workspace. Ask your
              agency owner to turn on the Facebook + Instagram inbox in Agency →
              Sub-accounts → Features &amp; access.
            </p>
          </div>
        </div>
      </section>
    );
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const keywords = overrideKeywords
        ? keywordsText
            .split(",")
            .map((s) => s.trim())
            .filter((s) => s.length > 0)
        : null;

      const email = overrideEmail ? notifyEmail.trim() || null : null;

      const res = await fetch(
        `/api/sub-accounts/${subAccountId}/ai-agent/channels/meta`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            enabled,
            contextMessageCount: contextCount,
            modelOverride: modelOverride.trim() || null,
            escalationKeywordsOverride: overrideKeywords ? keywords : null,
            escalationNotifyEmailOverride: overrideEmail ? email : null,
          }),
        }
      );
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        config?: AiChannelConfig;
      };
      if (!res.ok) {
        toast.error(data.error ?? "Failed to save Messenger & Instagram settings");
        return;
      }
      if (data.config) setConfig(data.config);
      toast.success("Messenger & Instagram channel saved");
    } catch {
      toast.error("Network error — try again");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="bg-card rounded-2xl border p-6">
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400">
          <MessagesSquare className="h-4 w-4" />
        </span>
        <div>
          <h2 className="text-base font-semibold">Messenger &amp; Instagram channel</h2>
          <p className="text-muted-foreground mt-1 text-sm">
            Operational settings for the Messenger &amp; Instagram agent. Persona, hours, and
            default escalation live on the{" "}
            <Link
              href={`/sa/${subAccountId}/ai-agents`}
              className="text-foreground underline-offset-2 hover:underline"
            >
              Overview
            </Link>
            .
          </p>
        </div>
      </div>

      {!metaConnected && (
        <div className="mt-4 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-amber-800 dark:text-amber-400">
          <strong>
            {subAccount?.metaConfig?.needsReconnect
              ? "Your Facebook connection has expired or was disconnected."
              : "Your Facebook Page isn't connected yet."}
          </strong>{" "}
          Replies send from this workspace&apos;s own Page and Instagram account.{" "}
          <Link
            href={`/sa/${subAccountId}/dashboard/settings`}
            className="underline-offset-2 hover:underline"
          >
            Open Workspace Settings → Facebook &amp; Instagram
          </Link>{" "}
          to {subAccount?.metaConfig?.needsReconnect ? "reconnect" : "connect"}.
        </div>
      )}

      {!profileReady && loaded && (
        <div className="mt-4 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-amber-800 dark:text-amber-400">
          <strong>Set the agent persona first.</strong> The toggle will
          be rejected until you save a persona prompt on the{" "}
          <Link
            href={`/sa/${subAccountId}/ai-agents`}
            className="underline-offset-2 hover:underline"
          >
            Overview
          </Link>
          .
        </div>
      )}

      <div className="bg-muted/20 text-muted-foreground mt-4 rounded-lg border p-3 text-xs">
        The AI only replies within Meta&apos;s 24-hour window after the person&apos;s
        last message. It never sends when a conversation&apos;s bot mode is off,
        and a reply that would contain fair-housing language is held as a draft
        for you instead of being sent. AI replies show as &quot;AI-sent&quot; in
        Conversations.
      </div>

      {!loaded ? (
        <p className="text-muted-foreground mt-6 text-sm">Loading…</p>
      ) : (
        <form className="mt-6 space-y-5" onSubmit={handleSave}>
          <label className="bg-muted/30 flex items-center justify-between gap-3 rounded-lg border p-3">
            <div>
              <p className="text-sm font-medium">
                Enable Messenger &amp; Instagram auto-replies
              </p>
              <p className="text-muted-foreground mt-0.5 text-xs">
                When on, messages to this workspace&apos;s Facebook Page and
                Instagram account get an AI reply in real time.
              </p>
            </div>
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              className="h-4 w-4 cursor-pointer"
            />
          </label>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="wa-context-count">Context messages (1-50)</Label>
              <Input
                id="wa-context-count"
                type="number"
                min={1}
                max={50}
                value={contextCount}
                onChange={(e) => setContextCount(Number(e.target.value) || 10)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="wa-model">
                Model (advanced — blank for default)
              </Label>
              <Input
                id="wa-model"
                value={modelOverride}
                onChange={(e) => setModelOverride(e.target.value)}
                placeholder="anthropic/claude-haiku-4.5"
              />
            </div>
          </div>
          <p className="text-muted-foreground text-[11px]">
            Default model: Claude Haiku 4.5. Override with{" "}
            <code>anthropic/claude-opus-4-7</code> for premium quality at ~50×
            the cost. Any OpenRouter model id works.
          </p>

          <div className="bg-muted/20 space-y-2 rounded-lg border p-3">
            <label className="flex items-center gap-2 text-sm font-medium">
              <input
                type="checkbox"
                checked={overrideKeywords}
                onChange={(e) => setOverrideKeywords(e.target.checked)}
                className="h-3.5 w-3.5"
              />
              Override default escalation keywords for Messenger &amp; Instagram
            </label>
            {overrideKeywords ? (
              <Input
                value={keywordsText}
                onChange={(e) => setKeywordsText(e.target.value)}
                placeholder="manager, human, complaint, stop ai"
              />
            ) : (
              <p className="text-muted-foreground text-[11px]">
                Using profile defaults:{" "}
                <code className="text-foreground">
                  {profile?.escalationKeywords.join(", ") || "(none set)"}
                </code>
              </p>
            )}
          </div>

          <div className="bg-muted/20 space-y-2 rounded-lg border p-3">
            <label className="flex items-center gap-2 text-sm font-medium">
              <input
                type="checkbox"
                checked={overrideEmail}
                onChange={(e) => setOverrideEmail(e.target.checked)}
                className="h-3.5 w-3.5"
              />
              Override escalation notification email for Messenger &amp; Instagram
            </label>
            {overrideEmail ? (
              <Input
                type="email"
                value={notifyEmail}
                onChange={(e) => setNotifyEmail(e.target.value)}
                placeholder="social-escalations@example.com"
              />
            ) : (
              <p className="text-muted-foreground text-[11px]">
                Using profile default:{" "}
                <code className="text-foreground">
                  {profile?.escalationNotifyEmail || "(none set)"}
                </code>
              </p>
            )}
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between pt-2">
            <p className="text-muted-foreground text-xs">
              Lifetime tokens used on Messenger &amp; Instagram:{" "}
              <span className="text-foreground font-medium">
                {totalTokens.toLocaleString()}
              </span>
            </p>
            <Button type="submit" disabled={saving}>
              {saving ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Saving…
                </>
              ) : (
                "Save Messenger & Instagram settings"
              )}
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}
