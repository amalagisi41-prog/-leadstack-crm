"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, ExternalLink, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { MailFormat, MailProof, MailProofApproval } from "@/types/direct-mail";
import { dmFetch } from "./dm-api";

export interface ProofState {
  proof: MailProof | null;
  approval: MailProofApproval | null;
  fingerprint: string;
  gate: { approved: boolean; reason: string | null };
}

/** The labelled stand-in shown wherever there is no rendered Lob proof. */
export function ProofPlaceholder({ format, label }: { format: MailFormat; label: string }) {
  const pages = format === "postcard_4x6" ? ["Front", "Back"] : ["Page 1"];
  return (
    <div className="flex flex-wrap gap-4">
      {pages.map((p) => (
        <div
          key={p}
          className="flex flex-col items-center justify-center rounded-lg border-2 border-dashed bg-muted/40 p-4 text-center"
          style={format === "postcard_4x6" ? { width: 300, height: 204 } : { width: 204, height: 264 }}
        >
          <div className="text-xs font-medium text-muted-foreground">{p}</div>
          <div className="mt-1 text-sm font-semibold">{label}</div>
        </div>
      ))}
    </div>
  );
}

/**
 * Step "Lob proof": render Lob's own proof of the current design in the
 * Test environment, show front and back, and record the user's approval.
 * A Live send stays locked (client AND server) until this design is approved.
 */
export function ProofPanel({
  subAccountId,
  campaignId,
  format,
  isAdmin,
  saveFirst,
  onChange,
  refreshKey = 0,
}: {
  subAccountId: string;
  campaignId: string;
  format: MailFormat;
  isAdmin: boolean;
  /** Persists the draft so the proof renders what's on screen. */
  saveFirst: () => Promise<boolean>;
  onChange: (state: ProofState | null) => void;
  /** Changes whenever the draft is saved, so the gate re-checks the design. */
  refreshKey?: number;
}) {
  const base = `/api/sub-accounts/${subAccountId}/direct-mail/campaigns/${campaignId}/proof`;
  const [state, setState] = useState<ProofState | null>(null);
  const [busy, setBusy] = useState<"render" | "approve" | null>(null);
  const [checked, setChecked] = useState(false);
  const polls = useRef(0);

  const apply = useCallback(
    (s: ProofState | null) => {
      setState(s);
      onChange(s);
    },
    [onChange],
  );

  const load = useCallback(async () => {
    try {
      apply(await dmFetch<ProofState>(base));
    } catch {
      apply(null);
    }
  }, [apply, base]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  // Lob renders in the background; poll until the images actually serve.
  useEffect(() => {
    if (state?.proof?.status !== "rendering") return;
    if (polls.current >= 30) return;
    const t = setTimeout(() => {
      polls.current += 1;
      void load();
    }, 3000);
    return () => clearTimeout(t);
  }, [state, load]);

  async function render() {
    if (!(await saveFirst())) return;
    setBusy("render");
    setChecked(false);
    polls.current = 0;
    try {
      apply(await dmFetch<ProofState>(base, { method: "POST" }));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not render the proof.");
    } finally {
      setBusy(null);
    }
  }

  async function approve() {
    if (!state?.proof) return;
    setBusy("approve");
    try {
      await dmFetch(`${base}/approve`, { method: "POST", body: { lobProofId: state.proof.lobId } });
      toast.success("Proof approved.");
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not approve the proof.");
      await load();
    } finally {
      setBusy(null);
    }
  }

  const proof = state?.proof ?? null;
  const stale = Boolean(proof && state && proof.fingerprint !== state.fingerprint);
  const current = proof && !stale ? proof : null;
  const approvedHere = Boolean(state?.gate.approved && state.approval);
  const pageLabels = format === "postcard_4x6" ? ["Front", "Back"] : ["Page 1"];

  return (
    <div className="space-y-3 text-sm">
      <p className="text-xs text-muted-foreground">
        Lob renders the proof in its Test environment from your saved draft: nothing is printed, mailed, or charged. A live
        send stays locked until you approve this proof, and any change to the design needs a new proof.
      </p>

      {!current && (
        <ProofPlaceholder
          format={format}
          label={stale ? "The design changed since the last proof" : "No Lob proof yet"}
        />
      )}

      {current && current.status === "rendering" && (
        <div className="flex items-center gap-2 text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Lob is rendering the proof…
        </div>
      )}
      {current && current.status === "failed" && (
        <p className="rounded-lg bg-destructive/10 p-3 text-xs text-destructive">{current.error ?? "Lob couldn't render this proof."}</p>
      )}
      {current && current.status === "ready" && (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-4">
            {current.pageImages.map((src, i) => (
              <figure key={i} className="space-y-1">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={src}
                  alt={`Lob proof, ${pageLabels[i] ?? `page ${i + 1}`}`}
                  className="rounded-lg border shadow-sm"
                  style={{ maxWidth: format === "postcard_4x6" ? 420 : 320 }}
                />
                <figcaption className="text-xs text-muted-foreground">{pageLabels[i] ?? `Page ${i + 1}`} · rendered by Lob</figcaption>
              </figure>
            ))}
          </div>
          {current.pdfUrl && (
            <a className="inline-flex items-center gap-1 text-xs underline" href={current.pdfUrl} target="_blank" rel="noreferrer">
              Open the full-size PDF proof <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      )}

      {approvedHere && state?.approval && (
        <p className="flex items-center gap-2 rounded-lg bg-emerald-50 p-3 text-xs text-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200">
          <CheckCircle2 className="h-4 w-4" />
          Proof approved by {state.approval.approvedByEmail ?? "an admin"} on {new Date(state.approval.approvedAt).toLocaleString()}.
        </p>
      )}

      {isAdmin && (
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="outline" onClick={() => void render()} disabled={busy !== null}>
            {busy === "render" && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
            {current ? "Re-render proof" : "Render proof with Lob"}
          </Button>
          {current?.status === "ready" && !approvedHere && (
            <>
              <label className="flex items-center gap-2 text-xs">
                <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
                I checked the front and back: photo, copy, return address, and QR placement.
              </label>
              <Button onClick={() => void approve()} disabled={!checked || busy !== null}>
                {busy === "approve" && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Approve proof
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
