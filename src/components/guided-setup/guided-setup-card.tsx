"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { AlertTriangle, Check, ChevronDown, Circle, Clock, ExternalLink, Lock, UserCheck } from "lucide-react";
import {
  currentStepIndex,
  isComplete,
  overallStatus,
  statusLine,
  type GuidedSetup,
  type GuidedStep,
} from "@/lib/guided-setup/types";

/**
 * Guided Setup accordion (Prompt 67 Part B). At rest: ONE line — name,
 * status, expand control. Expanded: only the current step is open;
 * completed steps are one line with a check; future steps are greyed lines.
 * Any step can be opened to review, but the current one stays dominant.
 *
 * Deep link: `?setup=<key>&step=N` expands the card with step N open and
 * highlighted (Zack's "Open step 3" links land here).
 */
export function GuidedSetupCard({
  setup,
  renderStepActions,
  footer,
  defaultExpanded = false,
  openStep,
  onOpenStepChange,
}: {
  setup: GuidedSetup;
  /** The step's one action (a field, a button). Rendered only when the step is open. */
  renderStepActions?: (step: GuidedStep, index: number) => ReactNode;
  footer?: ReactNode;
  defaultExpanded?: boolean;
  /** Controlled open step (0-based), for flows with "Save and continue". */
  openStep?: number;
  onOpenStepChange?: (i: number) => void;
}) {
  const current = currentStepIndex(setup);
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [openState, setOpenState] = useState<number>(current);
  const open = openStep ?? openState;
  const setOpen = (i: number) => {
    setOpenState(i);
    onOpenStepChange?.(i);
  };
  const [highlight, setHighlight] = useState<number | null>(null);
  const ref = useRef<HTMLElement>(null);

  // Keep the open step pinned to "current" as real state advances.
  useEffect(() => {
    if (openStep === undefined) setOpenState(current);
  }, [current, openStep]);

  // Deep link from Zack: ?setup=<key>&step=N
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("setup") !== setup.key) return;
    const n = Number(params.get("step"));
    setExpanded(true);
    if (Number.isInteger(n) && n >= 1 && n <= setup.steps.length) {
      setOpen(n - 1);
      setHighlight(n - 1);
    }
    ref.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    // Runs once per setup on mount; setOpen is intentionally not a dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setup.key, setup.steps.length]);

  const overall = overallStatus(setup);
  const tone =
    overall === "connected"
      ? "text-emerald-700 dark:text-emerald-400"
      : overall === "needs_attention"
        ? "text-destructive"
        : overall === "waiting"
          ? "text-amber-700 dark:text-amber-400"
          : "text-muted-foreground";

  return (
    <section
      ref={ref}
      id={`setup-${setup.key}`}
      className="rounded-xl border bg-card"
      aria-label={`${setup.name} setup`}
      data-testid={`guided-setup-${setup.key}`}
    >
      <button
        type="button"
        className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left"
        aria-expanded={expanded}
        onClick={() => setExpanded((v) => !v)}
      >
        <span className="font-medium">{setup.name}</span>
        <span className="flex items-center gap-3">
          <span className={`text-sm ${tone}`} data-testid="guided-status">{statusLine(setup)}</span>
          <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform ${expanded ? "rotate-180" : ""}`} />
        </span>
      </button>

      {expanded && (
        <div className="border-t px-5 pb-5 pt-2">
          {setup.off ? (
            <p className="flex items-start gap-2 py-3 text-sm text-muted-foreground">
              <Lock className="mt-0.5 h-4 w-4 shrink-0" /> {setup.off.reason}
            </p>
          ) : (
            <ol className="divide-y">
              {setup.steps.map((s, i) => {
                const isOpen = i === open;
                const future = i > current && current !== -1 && !isComplete(s);
                return (
                  <li key={s.id} data-testid={`guided-step-${i + 1}`} data-open={isOpen ? "true" : "false"}>
                    <button
                      type="button"
                      className={`flex w-full items-center gap-3 py-3 text-left text-sm ${future ? "text-muted-foreground/70" : ""}`}
                      aria-expanded={isOpen}
                      onClick={() => setOpen(isOpen ? -1 : i)}
                    >
                      {s.locked ? <Lock className="h-4 w-4 shrink-0 text-muted-foreground/60" aria-label="Locked" /> : <StepIcon status={s.status} />}
                      <span className={i === current ? "font-semibold" : ""}>
                        {i + 1}. {s.title}
                      </span>
                      {s.status === "confirmed" && (
                        <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">Confirmed by you</span>
                      )}
                      {s.estimate && i === current && <span className="ml-auto text-xs text-muted-foreground">{s.estimate}</span>}
                    </button>
                    {isOpen && (
                      <div
                        className={`mb-3 ml-7 space-y-3 rounded-lg p-4 text-sm ${
                          i === current ? "bg-primary/5" : "bg-muted/40"
                        } ${highlight === i ? "ring-2 ring-primary/50" : ""}`}
                      >
                        {s.locked ? (
                          <p className="text-xs text-muted-foreground" data-testid="guided-locked">
                            Finish step {setup.steps.findIndex((x) => !isComplete(x) && x.status !== "waiting") + 1} first. {s.evidence}
                          </p>
                        ) : (
                        <>
                        <p className={`text-xs ${s.status === "failed" ? "text-destructive" : "text-muted-foreground"}`}>{s.evidence}</p>
                        {s.status === "waiting" && s.waiting && (
                          <div className="space-y-1 rounded-md bg-amber-50 p-3 text-xs text-amber-950 dark:bg-amber-950/30 dark:text-amber-100" data-testid="guided-waiting">
                            <p><strong>Waiting on:</strong> {s.waiting.on}</p>
                            <p><strong>Whose move:</strong> {s.waiting.whoseMove}</p>
                            {s.waiting.typical && <p><strong>Usually takes:</strong> {s.waiting.typical}</p>}
                            <p><strong>When it clears:</strong> {s.waiting.whenClear}</p>
                          </div>
                        )}
                        {s.howTo.length > 0 && (
                          <ol className="list-decimal space-y-1 pl-5">
                            {s.howTo.map((h) => <li key={h}>{h}</li>)}
                          </ol>
                        )}
                        {s.status === "failed" && s.fix && (
                          <p className="rounded-md bg-destructive/10 p-3 text-xs"><strong>What to do:</strong> {s.fix}</p>
                        )}
                        <div className="flex flex-wrap items-center gap-3">
                          {s.link &&
                            (s.link.external ? (
                              <a href={s.link.href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary underline underline-offset-2">
                                {s.link.label} <ExternalLink className="h-3 w-3" />
                              </a>
                            ) : (
                              <Link href={s.link.href} className="text-primary underline underline-offset-2">{s.link.label}</Link>
                            ))}
                          {renderStepActions?.(s, i)}
                        </div>
                        <p className="text-[11px] text-muted-foreground">{s.verification}</p>
                        </>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
          {footer}
        </div>
      )}
    </section>
  );
}

function StepIcon({ status }: { status: GuidedStep["status"] }) {
  if (status === "done") return <Check className="h-4 w-4 shrink-0 text-emerald-600" aria-label="Done" />;
  if (status === "confirmed") return <UserCheck className="h-4 w-4 shrink-0 text-emerald-600" aria-label="Confirmed by you" />;
  if (status === "failed") return <AlertTriangle className="h-4 w-4 shrink-0 text-destructive" aria-label="Needs attention" />;
  if (status === "waiting") return <Clock className="h-4 w-4 shrink-0 text-amber-600" aria-label="Waiting" />;
  return <Circle className="h-4 w-4 shrink-0 text-muted-foreground/60" aria-label="Not done" />;
}
