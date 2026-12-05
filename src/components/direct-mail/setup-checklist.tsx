"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, Circle, Clock, Copy, ExternalLink, Loader2, Sparkles, UserCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { openAskAssistant } from "@/components/dashboard/ask-assistant-panel";
import { openCrispChatWithMessage } from "@/lib/crisp";
import type { DmSetupProgress, DmStep } from "@/lib/direct-mail/setup-guide";
import { dmFetch } from "./dm-api";

export const ZACK_LOB_PROMPT = "Walk me through connecting Lob, one step at a time.";

/** Zack's proactive offer, shown while Lob isn't connected or a step failed. */
export function DirectMailZackOffer() {
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-rose-200 bg-rose-50/60 p-4 sm:flex-row sm:items-center sm:justify-between dark:border-rose-900 dark:bg-rose-950/20" data-testid="dm-zack-offer">
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-rose-600">
          <Sparkles className="h-4 w-4 text-white" />
        </span>
        <div>
          <p className="text-sm font-semibold">Zack</p>
          <p className="text-sm">Want me to walk you through connecting Lob? Takes about 5 minutes.</p>
        </div>
      </div>
      <Button size="sm" className="bg-rose-600 hover:bg-rose-600/90" onClick={() => openAskAssistant({ prompt: ZACK_LOB_PROMPT })}>
        <Sparkles className="mr-1.5 h-3.5 w-3.5" /> Walk me through it
      </Button>
    </div>
  );
}

function StatusIcon({ status }: { status: DmStep["status"] }) {
  if (status === "done") return <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-label="Done" />;
  if (status === "confirmed") return <UserCheck className="h-4 w-4 text-emerald-600" aria-label="Confirmed by you" />;
  if (status === "failed") return <AlertTriangle className="h-4 w-4 text-destructive" aria-label="Failed" />;
  if (status === "waiting") return <Clock className="h-4 w-4 text-amber-600" aria-label="Waiting" />;
  return <Circle className="h-4 w-4 text-muted-foreground" aria-label="Not done" />;
}

/** The support message: setup state only, never keys or secrets. */
function supportSummary(subAccountId: string, progress: DmSetupProgress): string {
  return [
    `Direct Mail setup help — workspace ${subAccountId}`,
    ...progress.steps.map((s) => `• ${s.title}: ${s.status}${s.failureCode ? ` (${s.failureCode})` : ""} — ${s.evidence}`),
    "I followed the fix shown in AgentStack and it still fails.",
  ].join("\n");
}

/**
 * Settings → Direct Mail progress checklist. Mirrors Zack's walkthrough, is
 * derived from real state, and works on its own for anyone who ignores Zack.
 * Operator contact appears only after a recorded failure AND the user says
 * the specific fix didn't work.
 */
export function DirectMailSetupChecklist({
  subAccountId,
  isAdmin,
  refreshKey = 0,
  onProgress,
}: {
  subAccountId: string;
  isAdmin: boolean;
  refreshKey?: number;
  onProgress?: (p: DmSetupProgress) => void;
}) {
  const base = `/api/sub-accounts/${subAccountId}/direct-mail/setup`;
  const [progress, setProgress] = useState<DmSetupProgress | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [checkResult, setCheckResult] = useState<string | null>(null);
  const [triedFix, setTriedFix] = useState<Record<string, boolean>>({});
  const [copyText, setCopyText] = useState<string | null>(null);

  const apply = useCallback(
    (p: DmSetupProgress) => {
      setProgress(p);
      onProgress?.(p);
    },
    [onProgress],
  );

  const load = useCallback(async () => {
    try {
      apply((await dmFetch<{ progress: DmSetupProgress }>(base)).progress);
    } catch {
      /* gate off */
    }
  }, [apply, base]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  async function confirm(step: "account" | "payment", confirmed: boolean) {
    setBusy(step);
    try {
      apply((await dmFetch<{ progress: DmSetupProgress }>(`${base}/confirm`, { method: "POST", body: { step, confirmed } })).progress);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setBusy(null);
    }
  }

  async function checkNow() {
    setBusy("check");
    try {
      const r = await dmFetch<{ result: string; progress: DmSetupProgress }>(`${base}/verify`, { method: "POST" });
      setCheckResult(r.result);
      apply(r.progress);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not check with Lob.");
    } finally {
      setBusy(null);
    }
  }

  function contactSupport() {
    if (!progress) return;
    const text = supportSummary(subAccountId, progress);
    if (!openCrispChatWithMessage(text)) setCopyText(text);
  }

  if (!progress) return null;
  const done = progress.steps.filter((s) => s.status === "done" || s.status === "confirmed").length;
  const escalate = progress.steps.some((s) => s.status === "failed" && triedFix[s.id]);

  return (
    <section className="space-y-3 rounded-xl border p-4" aria-label="Direct Mail setup checklist" data-testid="dm-setup-checklist">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-semibold">Setup checklist</p>
          <p className="text-xs text-muted-foreground">{done} of {progress.steps.length} done. Each step is checked against your real setup.</p>
        </div>
        {isAdmin && (
          <Button size="sm" variant="outline" onClick={() => void checkNow()} disabled={busy !== null}>
            {busy === "check" && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />} Check with Lob now
          </Button>
        )}
      </div>
      {checkResult && <p className="rounded-lg bg-muted/60 p-2 text-xs">Just checked: {checkResult}</p>}

      <ol className="space-y-2">
        {progress.steps.map((s, i) => {
          const current = s.id === progress.currentStepId;
          return (
            <li key={s.id} className={`rounded-lg border p-3 text-sm ${current ? "border-primary/50 bg-primary/5" : ""}`}>
              <div className="flex items-start gap-2">
                <span className="mt-0.5"><StatusIcon status={s.status} /></span>
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="font-medium">
                    {i + 1}. {s.title}
                    {s.status === "confirmed" && <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-[11px] font-normal text-muted-foreground">Confirmed by you</span>}
                  </p>
                  <p className={`text-xs ${s.status === "failed" ? "text-destructive" : "text-muted-foreground"}`}>{s.evidence}</p>
                  {(current || s.status === "failed") && (
                    <ol className="list-decimal space-y-0.5 pl-5 text-xs">
                      {s.howTo.map((h) => <li key={h}>{h}</li>)}
                    </ol>
                  )}
                  {s.fix && (
                    <div className="rounded-md bg-destructive/10 p-2 text-xs">
                      <p><strong>Fix:</strong> {s.fix}</p>
                      {!triedFix[s.id] && (
                        <button type="button" className="mt-1 underline" onClick={() => setTriedFix({ ...triedFix, [s.id]: true })}>
                          I tried this fix and it still fails
                        </button>
                      )}
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-3 pt-1 text-xs">
                    {s.link.external ? (
                      <a href={s.link.href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary underline underline-offset-2">
                        {s.link.label} <ExternalLink className="h-3 w-3" />
                      </a>
                    ) : (
                      <Link href={s.link.href} className="text-primary underline underline-offset-2">{s.link.label}</Link>
                    )}
                    {isAdmin && (s.id === "account" || s.id === "payment") && s.status !== "done" && (
                      s.status === "confirmed" ? (
                        <button type="button" className="text-muted-foreground underline" disabled={busy !== null} onClick={() => void confirm(s.id as "account" | "payment", false)}>
                          Undo
                        </button>
                      ) : (
                        <Button size="sm" variant="outline" className="h-7" disabled={busy !== null} onClick={() => void confirm(s.id as "account" | "payment", true)}>
                          {busy === s.id && <Loader2 className="mr-1 h-3 w-3 animate-spin" />} I&apos;ve done this
                        </Button>
                      )
                    )}
                  </div>
                </div>
              </div>
            </li>
          );
        })}
      </ol>

      {escalate && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-100">
          <p className="font-medium">Still stuck? Contact support</p>
          <p className="mt-0.5">We&apos;ll send support your setup state above (no keys or secrets), so you won&apos;t have to explain it again.</p>
          <Button size="sm" className="mt-2" onClick={contactSupport}>Contact support</Button>
          {copyText && (
            <div className="mt-2 space-y-1">
              <p>Chat isn&apos;t available on this deployment. Copy this summary into your message to support:</p>
              <pre className="whitespace-pre-wrap rounded bg-background p-2 font-mono text-[11px]">{copyText}</pre>
              <Button size="sm" variant="outline" onClick={() => void navigator.clipboard.writeText(copyText).then(() => toast.success("Copied"))}>
                <Copy className="mr-1 h-3 w-3" /> Copy
              </Button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
