"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Brain, Loader2, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useSubAccount } from "@/context/sub-account-context";
import {
  MEMORY_CATEGORIES,
  categoryLabel,
  describeSource,
  type MemoryCategory,
  type MemoryEntry,
} from "@/lib/assistant/memory";

const SELECT =
  "flex h-9 rounded-lg border border-input bg-background px-2.5 text-sm text-foreground outline-none [&_option]:bg-background";

/** Workspace Settings → Admin → Zack's memory. */
export function ZackMemorySection() {
  const { subAccountId } = useSubAccount();
  const [entries, setEntries] = useState<MemoryEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ fact: string; category: MemoryCategory }>({ fact: "", category: "market" });
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/sub-accounts/${subAccountId}/zack-memory`);
      const data = (await res.json()) as { entries?: MemoryEntry[]; error?: string };
      if (!res.ok) throw new Error(data.error ?? "Couldn't load Zack's memory.");
      setEntries(data.entries ?? []);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load Zack's memory.");
    }
  }, [subAccountId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function save(entryId: string | null) {
    setBusy(true);
    try {
      const res = entryId
        ? await fetch(`/api/sub-accounts/${subAccountId}/zack-memory/${entryId}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(draft),
          })
        : await fetch(`/api/sub-accounts/${subAccountId}/zack-memory`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...draft, confirmed: true, via: "settings" }),
          });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Couldn't save.");
      toast.success(entryId ? "Memory updated." : "Memory added.");
      setEditing(null);
      setAdding(false);
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(e: MemoryEntry) {
    if (!confirm(`Delete this memory?\n\n"${e.fact}"`)) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/sub-accounts/${subAccountId}/zack-memory/${e.id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Couldn't delete.");
      toast.success("Memory deleted.");
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't delete.");
    } finally {
      setBusy(false);
    }
  }

  const editor = (entryId: string | null) => (
    <div className="space-y-2 rounded-lg border bg-background p-3">
      <select
        aria-label="Category"
        className={SELECT}
        value={draft.category}
        onChange={(e) => setDraft((d) => ({ ...d, category: e.target.value as MemoryCategory }))}
      >
        {MEMORY_CATEGORIES.map((c) => (
          <option key={c.id} value={c.id}>{c.label}</option>
        ))}
      </select>
      <Textarea
        aria-label="What Zack should remember"
        rows={2}
        maxLength={300}
        value={draft.fact}
        onChange={(e) => setDraft((d) => ({ ...d, fact: e.target.value }))}
        placeholder="e.g. My farm is Stamford and Darien, $500k–$1.5M"
      />
      <div className="flex gap-2">
        <Button size="sm" disabled={busy || !draft.fact.trim()} onClick={() => save(entryId)}>
          {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null}Save
        </Button>
        <Button size="sm" variant="ghost" onClick={() => { setEditing(null); setAdding(false); }}>Cancel</Button>
      </div>
    </div>
  );

  return (
    <section id="zack-memory" className="rounded-2xl border bg-card p-6">
      <header className="mb-4 flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-rose-600/10 text-rose-600">
            <Brain className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-base font-semibold">Zack&apos;s memory</h2>
            <p className="text-muted-foreground mt-0.5 text-sm">
              Facts about your business that Zack uses to tailor its answers. Zack only saves something after you confirm it.
            </p>
          </div>
        </div>
        {!adding ? (
          <Button size="sm" variant="outline" onClick={() => { setAdding(true); setEditing(null); setDraft({ fact: "", category: "market" }); }}>
            Add a memory
          </Button>
        ) : null}
      </header>

      {adding ? <div className="mb-4">{editor(null)}</div> : null}

      {error ? <p className="text-sm text-red-600">{error}</p> : null}
      {entries === null && !error ? <p className="text-muted-foreground text-sm">Loading…</p> : null}

      {entries && entries.length === 0 ? (
        <div className="text-muted-foreground rounded-lg border border-dashed p-4 text-sm" data-testid="zack-memory-empty">
          <p className="text-foreground font-medium">Zack doesn&apos;t remember anything yet.</p>
          <p className="mt-1">
            Zack can remember things you tell it about your business: your farm towns and price range, whether you mostly work with buyers, sellers or investors, how you like to follow up, your brokerage and team, and standing decisions like &ldquo;text first, never email&rdquo;.
          </p>
          <p className="mt-1">
            Nothing is saved without your OK: Zack asks first, and you click to confirm. Passwords, tax IDs and payment details are never stored, and neither is connection or setup status, which Zack always checks live.
          </p>
        </div>
      ) : null}

      {entries && entries.length > 0 ? (
        <ul className="divide-y rounded-lg border">
          {entries.map((e) => (
            <li key={e.id} className="p-3">
              {editing === e.id ? (
                editor(e.id)
              ) : (
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-muted-foreground text-xs font-medium">{categoryLabel(e.category)}</p>
                    <p className="text-sm">{e.fact}</p>
                    <p className="text-muted-foreground mt-1 text-xs">
                      {describeSource(e.source)} · Updated {new Date(e.updatedAt).toLocaleDateString()}
                    </p>
                    {e.history?.length ? (
                      <details className="mt-2 rounded-lg border bg-muted/20 px-3 py-2">
                        <summary className="cursor-pointer text-xs font-medium">
                          View {e.history.length} earlier version{e.history.length === 1 ? "" : "s"}
                        </summary>
                        <ol className="mt-2 space-y-2">
                          {[...e.history].reverse().map((version, index) => (
                            <li
                              key={`${version.replacedAt}-${index}`}
                              className="border-l-2 pl-3"
                            >
                              <p className="text-sm">{version.fact}</p>
                              <p className="text-muted-foreground mt-0.5 text-xs">
                                {categoryLabel(version.category)} · {describeSource(version.source)} · Replaced {new Date(version.replacedAt).toLocaleString()}
                              </p>
                            </li>
                          ))}
                        </ol>
                      </details>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 gap-1">
                    <Button size="icon" variant="ghost" aria-label={`Edit "${e.fact}"`} onClick={() => { setEditing(e.id); setAdding(false); setDraft({ fact: e.fact, category: e.category }); }}>
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button size="icon" variant="ghost" aria-label={`Delete "${e.fact}"`} disabled={busy} onClick={() => remove(e)}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
