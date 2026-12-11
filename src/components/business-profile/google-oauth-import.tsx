"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Loader2, Sparkles, Check, Chrome, RotateCcw, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { useSubAccount } from "@/context/sub-account-context";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { BusinessProfileContent } from "@/types/business-profile";
import { divergentFields } from "@/lib/business-profile/google-import-map";

interface ConnectionMarker {
  connected: boolean;
  accountEmail: string;
  locationName: string;
  locationTitle: string;
  connectedAt: string;
}

interface LocationSummary {
  name: string;
  title: string;
  address: string;
}

interface ImportResponse {
  success?: boolean;
  mode?: "single" | "pick" | "refresh";
  accountEmail?: string;
  locations?: LocationSummary[];
  location?: { name: string; title: string };
  profile?: Partial<BusinessProfileContent>;
  completeness?: number;
  error?: string;
  code?: string;
}

const FIELD_LABELS: Partial<Record<keyof BusinessProfileContent, string>> = {
  brokerage: "Business name",
  representativeName: "Account holder",
  phone: "Phone",
  website: "Website",
  serviceAreas: "Service areas",
  businessHours: "Hours",
  bio: "Description",
  officeStreet: "Street",
  officeCity: "City",
  officeState: "State",
  officeZip: "Zip",
  specialties: "Categories",
  googleBusinessProfileUrl: "Google listing link",
  headshotUrl: "Photo",
};

interface GoogleOAuthImportProps {
  /** Receives only the fields the user chose. Nothing is saved from here. */
  onProfileImported: (profile: Partial<BusinessProfileContent>) => void;
  /** The Blueprint as it stands in the form, used to flag disagreements. */
  currentProfile?: Partial<BusinessProfileContent>;
  refreshLabel?: string;
}

/**
 * Read the import reply, and fail with the HTTP status when the reply is not
 * our JSON (an HTML redirect or error page from the platform never reached the
 * import route, so the server has nothing to log).
 */
async function readImportReply(res: Response): Promise<ImportResponse> {
  const type = res.headers.get("content-type") ?? "";
  if (!type.includes("application/json")) {
    throw new ImportTransportError(res.status, type || "no content type");
  }
  return (await res.json()) as ImportResponse;
}

class ImportTransportError extends Error {
  constructor(readonly status: number, readonly contentType: string) {
    super(`HTTP ${status}, ${contentType}`);
  }
}

function describeFailure(error: unknown): string {
  if (error instanceof ImportTransportError) return error.message;
  if (error instanceof Error) return error.name;
  return "unknown error";
}

export function GoogleOAuthImport({ onProfileImported, currentProfile = {}, refreshLabel }: GoogleOAuthImportProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { subAccountId } = useSubAccount();
  const base = `/api/sub-accounts/${subAccountId}/business-profile/import-google`;

  const [connection, setConnection] = useState<ConnectionMarker | null>(null);
  const [busy, setBusy] = useState(false);
  const [picker, setPicker] = useState<{ accountEmail: string; locations: LocationSummary[] } | null>(null);
  const [review, setReview] = useState<ImportResponse | null>(null);
  const [chosen, setChosen] = useState<Record<string, boolean>>({});

  async function loadStatus() {
    try {
      const res = await fetch(`${base}?status=1`, { cache: "no-store" });
      const data = (await res.json()) as { connection?: ConnectionMarker | null };
      setConnection(data.connection ?? null);
    } catch {
      setConnection(null);
    }
  }

  useEffect(() => {
    if (subAccountId) void loadStatus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subAccountId]);

  function reportError(data: ImportResponse, fallback: string) {
    toast.error(data.error || fallback, {
      description: data.code ? `Reference: ${data.code}` : undefined,
    });
  }

  function openResult(data: ImportResponse) {
    if (data.mode === "pick" && data.locations) {
      setPicker({ accountEmail: data.accountEmail ?? "", locations: data.locations });
      return;
    }
    if (data.profile) {
      const profile = data.profile;
      const conflicts = new Set(divergentFields(currentProfile, profile));
      const initial: Record<string, boolean> = {};
      for (const key of Object.keys(profile)) initial[key] = !conflicts.has(key as keyof BusinessProfileContent);
      setChosen(initial);
      setReview(data);
    }
  }

  async function takePendingOnLoad() {
    try {
      const res = await fetch(`${base}?pending=1`, { cache: "no-store" });
      const data = await readImportReply(res);
      if (res.ok && data.success) {
        openResult(data);
        await loadStatus();
      }
    } catch {
      // Silent on load: the explicit Connect and Refresh actions report errors.
    }
  }

  // Silent check on every load: a return kept while billing was pending is
  // completed here once, as soon as the workspace can reach this page.
  async function takePending() {
    setBusy(true);
    try {
      const res = await fetch(`${base}?pending=1`, { cache: "no-store" });
      const data = await readImportReply(res);
      if (res.ok && data.success) {
        openResult(data);
        await loadStatus();
      } else if (data.code !== "NO_PENDING_RETURN") {
        reportError(data, "Couldn't import from Google this time. Try again.");
      }
    } catch (error) {
      toast.error(`Couldn't reach Google just now (${describeFailure(error)}). Try again in a few minutes.`);
    } finally {
      setBusy(false);
      router.replace(window.location.pathname);
    }
  }

  useEffect(() => {
    if (subAccountId) void takePendingOnLoad();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subAccountId]);

  // Google sends the browser back with a one-time code. Exchange it once.
  useEffect(() => {
    const code = searchParams.get("oauth_code");
    const state = searchParams.get("oauth_state");
    const oauthError = searchParams.get("oauth_error");
    if (oauthError) {
      toast.error(searchParams.get("error_message") || "Google import was not completed. You can still fill in your Blueprint manually.");
      router.replace(window.location.pathname);
      return;
    }
    if (!code || !state) {
      // The server kept the return (billing or navigation); take it once.
      if (searchParams.get("google_return") === "1") void takePending();
      return;
    }
    void (async () => {
      setBusy(true);
      try {
        const res = await fetch(`${base}?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}`, { cache: "no-store" });
        const data = await readImportReply(res);
        if (res.ok && data.success) {
          openResult(data);
          await loadStatus();
        } else {
          reportError(data, "Couldn't import from Google this time. Try again.");
        }
      } catch (error) {
        toast.error(`Couldn't reach Google just now (${describeFailure(error)}). Try again in a few minutes.`);
      } finally {
        setBusy(false);
        router.replace(window.location.pathname);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  async function run(url: string, failure: string) {
    setBusy(true);
    try {
      const res = await fetch(url, { cache: "no-store" });
      const data = await readImportReply(res);
      if (res.ok && data.success) {
        openResult(data);
        await loadStatus();
      } else {
        reportError(data, failure);
      }
    } catch (error) {
      toast.error(`${failure} (${describeFailure(error)})`);
    } finally {
      setBusy(false);
    }
  }

  async function startConnect() {
    setBusy(true);
    try {
      const res = await fetch(base, { method: "POST" });
      const data = (await res.json()) as { authUrl?: string; error?: string };
      if (!res.ok || !data.authUrl) throw new Error(data.error || "Google sign-in could not start.");
      window.location.href = data.authUrl;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Google sign-in could not start.");
      setBusy(false);
    }
  }

  async function disconnect() {
    setBusy(true);
    try {
      await fetch(base, { method: "DELETE" });
      setConnection(null);
      toast.info("Google connection removed. Nothing in your Blueprint was changed.");
    } finally {
      setBusy(false);
    }
  }

  function applyReview() {
    if (!review?.profile) return;
    const selected: Partial<BusinessProfileContent> = {};
    for (const [key, value] of Object.entries(review.profile)) {
      if (chosen[key] && value !== undefined) (selected as Record<string, unknown>)[key] = value;
    }
    const count = Object.keys(selected).length;
    onProfileImported(selected);
    setReview(null);
    toast.success(
      count
        ? `${count} field${count === 1 ? "" : "s"} pulled from your Google profile. Review them, then save the Blueprint.`
        : "No fields were selected, so nothing changed."
    );
  }

  const reviewConflicts = useMemo(
    () => (review?.profile ? divergentFields(currentProfile, review.profile) : []),
    [review, currentProfile]
  );
  const reviewKeys = review?.profile ? (Object.keys(review.profile) as (keyof BusinessProfileContent)[]) : [];

  return (
    <>
      <div className="mb-4 rounded-lg border border-blue-200 bg-blue-50/40 p-3 dark:border-blue-900 dark:bg-blue-950/30">
        <p className="text-xs text-blue-800 dark:text-blue-200">
          Import your Google Business Profile to fill in your Blueprint. Imported values appear in the form, labelled
          &ldquo;From your Google profile,&rdquo; and nothing is saved until you press Save.
        </p>
      </div>

      <div className="rounded-lg border border-blue-200 bg-blue-50/40 p-4 dark:border-blue-900 dark:bg-blue-950/30">
        <div className="flex items-center gap-2">
          <Chrome className="h-4 w-4 text-blue-600" />
          <h3 className="text-sm font-semibold">{refreshLabel ?? "Import from Google Business Profile"}</h3>
          {connection ? (
            <span className="flex items-center gap-1 rounded-full bg-green-100 px-2 py-0.5 text-[10px] font-medium text-green-700 dark:bg-green-950 dark:text-green-300">
              <Check className="h-3 w-3" /> Connected
            </span>
          ) : null}
        </div>

        {connection ? (
          <p className="mt-2 text-xs text-muted-foreground" data-testid="google-connected-summary">
            Connected as <span className="font-medium">{connection.accountEmail || "your Google account"}</span>
            {connection.locationTitle ? (
              <>
                {" "}· <span className="font-medium">{connection.locationTitle}</span>
              </>
            ) : null}
          </p>
        ) : (
          <p className="text-muted-foreground mt-1 text-xs">
            Connect the Google account that manages your business profile. You&apos;ll choose the location if the account
            has more than one.
          </p>
        )}

        <div className="mt-3 flex flex-wrap gap-2">
          {connection ? (
            <>
              <Button type="button" size="sm" onClick={() => run(`${base}?refresh=1`, "Couldn't refresh from Google this time. Try again.")} disabled={busy}>
                {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
                Refresh from Google
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={disconnect} disabled={busy}>
                <RotateCcw className="mr-2 h-4 w-4" />
                Disconnect
              </Button>
            </>
          ) : (
            <Button type="button" size="sm" onClick={startConnect} disabled={busy}>
              {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Chrome className="mr-2 h-4 w-4" />}
              Connect with Google
            </Button>
          )}
        </div>
      </div>

      {/* Location picker: several locations never auto-pick. */}
      <Dialog open={picker !== null} onOpenChange={(open) => !open && setPicker(null)}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] max-w-lg overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Choose the location to import</DialogTitle>
            <DialogDescription>
              {picker?.accountEmail ? `${picker.accountEmail} manages ${picker.locations.length} locations.` : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            {picker?.locations.map((loc) => (
              <button
                key={loc.name}
                type="button"
                className="w-full rounded-lg border p-3 text-left text-sm hover:border-foreground/40"
                onClick={async () => {
                  setPicker(null);
                  await run(`${base}?location=${encodeURIComponent(loc.name)}`, "Couldn't import that location. Try again.");
                }}
              >
                <span className="font-medium">{loc.title}</span>
                {loc.address ? <span className="text-muted-foreground block text-xs">{loc.address}</span> : null}
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {/* Review before save: nothing reaches the form until the user confirms. */}
      <Dialog open={review !== null} onOpenChange={(open) => !open && setReview(null)}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Review your Google Business Profile</DialogTitle>
            <DialogDescription>
              Tick the fields to pull into your Blueprint. Fields that already differ from your Blueprint start unticked, so
              your saved wording is never replaced by surprise.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            {reviewKeys.map((key) => {
              const value = String(review?.profile?.[key] ?? "");
              const conflict = reviewConflicts.includes(key);
              return (
                <label key={key} className="flex items-start gap-3 rounded-md border p-2 text-sm">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={!!chosen[key]}
                    onChange={(e) => setChosen((c) => ({ ...c, [key]: e.target.checked }))}
                  />
                  <span className="flex-1">
                    <span className="font-medium">{FIELD_LABELS[key] ?? key}</span>
                    <span className="block break-words">{value}</span>
                    {conflict ? (
                      <span className="block text-xs text-amber-800 dark:text-amber-300">
                        Differs from your Blueprint ({String(currentProfile[key] ?? "")}). Tick to replace it.
                      </span>
                    ) : null}
                  </span>
                </label>
              );
            })}
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={() => setReview(null)}>Cancel</Button>
            <Button type="button" onClick={applyReview}>
              <Sparkles className="mr-2 h-4 w-4" /> Pull selected into Blueprint
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
