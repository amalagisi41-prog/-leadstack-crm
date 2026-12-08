"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, Mail, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useSubAccount } from "@/context/sub-account-context";
import { dmFetch, usd } from "@/components/direct-mail/dm-api";
import type { MailCampaignDoc } from "@/types/direct-mail";
import { DirectMailZackOffer } from "@/components/direct-mail/setup-checklist";

type CampaignRow = Omit<MailCampaignDoc, "createdAt" | "updatedAt" | "confirmedAt" | "submittedAt"> & {
  createdAt: string | null;
};

const STATUS_LABEL: Record<MailCampaignDoc["status"], string> = {
  draft: "Draft",
  submitting: "Submitting",
  submitted: "Submitted",
  partially_failed: "Partially failed",
  failed: "Failed",
};

/**
 * Marketing → Direct Mail. Campaign list, the do-not-mail list, and the
 * entry to the builder. Fulfilled by Lob on the workspace's own account.
 */
export default function DirectMailPage() {
  const router = useRouter();
  const { subAccountId, subAccount, isAdmin, saPath, loading: subLoading } = useSubAccount();
  const enabled = subAccount?.directMailEnabledByAgency === true;
  const connected = subAccount?.directMailConfig?.connected === true;
  const [campaigns, setCampaigns] = useState<CampaignRow[] | null>(null);
  const [suppression, setSuppression] = useState<Array<{ key: string; display: string; reason: string }>>([]);
  const [newAddress, setNewAddress] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [c, s] = await Promise.all([
        dmFetch<{ campaigns: CampaignRow[] }>(`/api/sub-accounts/${subAccountId}/direct-mail/campaigns`),
        dmFetch<{ entries: typeof suppression }>(`/api/sub-accounts/${subAccountId}/direct-mail/suppression`),
      ]);
      setCampaigns(c.campaigns);
      setSuppression(s.entries);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load Direct Mail.");
    }
  }, [subAccountId]);

  useEffect(() => {
    if (enabled) void load();
  }, [enabled, load]);

  // Neutral loading state until the workspace (and its feature flag) has
  // loaded — the gate message only appears once the check returns "off".
  if (subLoading || !subAccount) {
    return <div className="mx-auto max-w-2xl p-8" aria-busy="true"><div className="h-24 animate-pulse rounded-xl bg-muted/50" /></div>;
  }

  if (!enabled) {
    return (
      <div className="mx-auto max-w-2xl p-8 text-center text-sm text-muted-foreground">
        Direct Mail is in a limited pilot and isn&apos;t turned on for this workspace.
      </div>
    );
  }

  async function createCampaign() {
    setBusy(true);
    try {
      const r = await dmFetch<{ id: string }>(`/api/sub-accounts/${subAccountId}/direct-mail/campaigns`, { method: "POST", body: {} });
      router.push(saPath(`/marketing/direct-mail/${r.id}`));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not create a campaign.");
      setBusy(false);
    }
  }

  async function addSuppression() {
    try {
      await dmFetch(`/api/sub-accounts/${subAccountId}/direct-mail/suppression`, { method: "POST", body: { address: newAddress } });
      setNewAddress("");
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not add that address.");
    }
  }

  async function removeSuppression(key: string) {
    try {
      await dmFetch(`/api/sub-accounts/${subAccountId}/direct-mail/suppression?key=${key}`, { method: "DELETE" });
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not remove.");
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold">
            <Mail className="h-5 w-5" /> Direct Mail
          </h1>
          <p className="mt-1 max-w-xl text-sm text-muted-foreground">
            Send just-sold and seller postcards or letters to contacts already in your workspace. Every QR scan and form
            response comes back here. Fulfilled by Lob on your own Lob account.
          </p>
        </div>
        {isAdmin && connected && (
          <Button onClick={() => void createCampaign()} disabled={busy}>
            {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Plus className="mr-1.5 h-4 w-4" />} New mail campaign
          </Button>
        )}
      </header>

      {!connected && isAdmin && <DirectMailZackOffer />}
      {!connected && (
        <div className="rounded-xl border border-amber-300/60 bg-amber-50 p-4 text-sm dark:bg-amber-950/20">
          <p className="font-medium">Connect your Lob account to start.</p>
          <p className="mt-1 text-muted-foreground">
            Mail is printed and billed by Lob on your own account.{" "}
            <Link className="text-primary underline" href={saPath("/dashboard/settings?tab=admin&setup=direct-mail#setup-direct-mail")}>
              Open Direct Mail settings
            </Link>
          </p>
        </div>
      )}

      {error && <p className="text-sm text-destructive">{error}</p>}

      <section className="rounded-2xl border bg-card">
        <h2 className="border-b px-5 py-3 text-sm font-semibold">Campaigns</h2>
        {campaigns === null ? (
          <p className="p-5 text-sm text-muted-foreground">Loading…</p>
        ) : campaigns.length === 0 ? (
          <p className="p-5 text-sm text-muted-foreground">No mail campaigns yet.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-5 py-2">Campaign</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Pieces</th>
                <th className="px-3 py-2">Scans</th>
                <th className="px-3 py-2">Cost</th>
              </tr>
            </thead>
            <tbody>
              {campaigns.map((c) => (
                <tr key={c.id} className="border-t">
                  <td className="px-5 py-2">
                    <Link className="font-medium hover:underline" href={saPath(`/marketing/direct-mail/${c.id}`)}>
                      {c.name}
                    </Link>
                    <div className="text-xs text-muted-foreground">
                      {c.code}
                      {c.environment === "test" && " · Test (nothing printed or charged)"}
                    </div>
                  </td>
                  <td className="px-3 py-2">{STATUS_LABEL[c.status]}</td>
                  <td className="px-3 py-2">{c.status === "draft" ? "—" : c.totals.submitted}</td>
                  <td className="px-3 py-2">{c.totals.scans}</td>
                  <td className="px-3 py-2">{c.status === "draft" ? "—" : usd(c.environment === "live" ? c.ledgerTotal : 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="rounded-2xl border bg-card p-5">
        <h2 className="text-sm font-semibold">Do-not-mail list</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          These addresses are left out of every campaign automatically, even if the contact is re-imported.
        </p>
        {isAdmin && (
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <Input className="min-w-0 flex-1" value={newAddress} onChange={(e) => setNewAddress(e.target.value)} placeholder="123 Main St, Hartford, CT 06103" />
            <Button variant="outline" onClick={() => void addSuppression()} disabled={!newAddress.trim()}>
              Add
            </Button>
          </div>
        )}
        <ul className="mt-3 divide-y text-sm">
          {suppression.map((s) => (
            <li key={s.key} className="flex items-center justify-between gap-3 py-2">
              <span className="min-w-0 break-words">{s.display}</span>
              {isAdmin && (
                <button className="text-muted-foreground hover:text-destructive" onClick={() => void removeSuppression(s.key)} aria-label="Remove">
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </li>
          ))}
          {suppression.length === 0 && <li className="py-2 text-xs text-muted-foreground">No addresses yet.</li>}
        </ul>
      </section>
    </div>
  );
}
