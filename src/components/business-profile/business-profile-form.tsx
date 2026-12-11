"use client";

import { TEMPLATE_FIELD_LABELS, templateFields, withoutTemplates } from "@/lib/business-profile/templates";
import { launchEssentialGaps } from "@/lib/business-profile/compile";
import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  BookOpen,
  ArrowRight,
  Check,
  Eye,
  ExternalLink,
  Globe2,
  Loader2,
  Plus,
  Shield,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { useSubAccount } from "@/context/sub-account-context";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  businessProfileCompleteness,
  compileBusinessProfilePrompt,
} from "@/lib/business-profile/compile";
import { openAskAssistant } from "@/components/dashboard/ask-assistant-panel";
import {
  MediaLibrary,
  type MediaAsset,
} from "@/components/media/media-library";
import {
  BRAND_VOICES,
  EMPTY_BUSINESS_PROFILE,
  SERVICE_SPECIALTIES,
  type BusinessProfileContent,
} from "@/types/business-profile";
import { readJson } from "@/lib/http/read-json";
import { GoogleOAuthImport } from "@/components/business-profile/google-oauth-import";
import { isLikelyOrganizationName } from "@/lib/business-profile/name";

const MAX_LIST_ITEMS = 30;
const PROFILE_EXPORT_ALIASES: Record<string, keyof BusinessProfileContent> = {
  agent: "agentName",
  agentname: "agentName",
  name: "agentName",
  title: "title",
  brokerage: "brokerage",
  company: "brokerage",
  license: "licenseNumber",
  licensenumber: "licenseNumber",
  licensestate: "licenseStates",
  licensestates: "licenseStates",
  phone: "phone",
  telephone: "phone",
  email: "email",
  website: "website",
  serviceareas: "serviceAreas",
  specialties: "specialties",
  services: "services",
  bio: "bio",
  biography: "bio",
  clientpromise: "clientPromise",
  languages: "languages",
  testimonials: "testimonials",
};

function normalizeProfileExport(text: string): Partial<BusinessProfileContent> {
  const trimmed = text.trim();
  let entries: Array<[string, unknown]> = [];
  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    const source =
      parsed && typeof parsed.profile === "object" && parsed.profile !== null
        ? (parsed.profile as Record<string, unknown>)
        : parsed;
    entries = Object.entries(source);
  } catch {
    const lines = trimmed.split(/\r?\n/).filter(Boolean);
    entries = lines.map((line) => {
      const separator = line.indexOf("=") >= 0 ? line.indexOf("=") : line.indexOf(",");
      return separator > 0
        ? [line.slice(0, separator).trim(), line.slice(separator + 1).trim()]
        : ["", ""];
    });
  }

  const result: Partial<BusinessProfileContent> = {};
  for (const [rawKey, rawValue] of entries) {
    const key = PROFILE_EXPORT_ALIASES[rawKey.toLowerCase().replace(/[^a-z]/g, "")];
    if (!key || rawValue == null) continue;
    const value = Array.isArray(rawValue)
      ? rawValue.join(", ")
      : String(rawValue).trim();
    if (!value) continue;
    if (key === "services") {
      result.services = value
        .split(/[,;|]/)
        .map((item) => item.trim().toLowerCase().replace(/\s+/g, "_") as BusinessProfileContent["services"][number])
        .filter((item) => SERVICE_SPECIALTIES.some((service) => service.id === item));
    } else {
      (result[key] as string) = value.slice(0, 4000);
    }
  }
  return result;
}

/**
 * "Tell us about your business once. AgentStack handles the rest."
 *
 * The setup surface for the central Business Profile. Every field feeds the
 * compiled Business Profile block that every AI agent reads before acting,
 * so this one form grounds the receptionist, follow-up, intake, listing-copy
 * and review agents at the same time.
 */

const input =
  "w-full rounded-lg border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-blue-500/30";

function Field({
  label,
  hint,
  children,
  aiField,
  onAssist,
  assisting,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
  aiField?: keyof BusinessProfileContent;
  onAssist?: (field: keyof BusinessProfileContent, label: string) => void;
  assisting?: boolean;
}) {
  return (
    <label className="block">
      <span className="mb-1 flex items-center justify-between gap-2">
        <span className="text-muted-foreground text-xs font-medium">
          {label}
        </span>
        {aiField && onAssist ? (
          <button
            type="button"
            disabled={assisting}
            onClick={(event) => {
              event.preventDefault();
              onAssist(aiField, label);
            }}
            className="flex items-center gap-1 text-[11px] font-medium text-pink-600 hover:text-pink-700 disabled:opacity-50"
          >
            {assisting ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Sparkles className="h-3 w-3" />
            )}
            AI assist
          </button>
        ) : null}
      </span>
      {children}
      {hint ? (
        <span className="text-muted-foreground mt-1 block text-[11px]">
          {hint}
        </span>
      ) : null}
    </label>
  );
}

/** Source label + divergence for a field pulled from the Google profile. */
function GoogleNote({ value, google, onUseGoogle }: { value: string; google: string | undefined; onUseGoogle: () => void }) {
  if (!google) return null;
  if (value.trim() === google) {
    return <span className="mt-1 block text-[11px] text-muted-foreground" data-testid="google-source">From your Google profile</span>;
  }
  return (
    <span className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-amber-800 dark:text-amber-300" data-testid="google-differs">
      Differs from your Google profile ({google.length > 60 ? `${google.slice(0, 60)}…` : google}) —
      <button type="button" className="underline" onClick={onUseGoogle}>Use Google&apos;s value</button>
      <span>or keep yours (update it on Google to match).</span>
    </span>
  );
}

function StarterFlag({ show }: { show: boolean }) {
  if (!show) return null;
  return (
    <span className="mt-1 inline-flex items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-900 dark:bg-amber-900/40 dark:text-amber-100" data-testid="starter-flag">
      Starter content — replace with your own
    </span>
  );
}

function Section({
  title,
  desc,
  children,
}: {
  title: string;
  desc: string;
  children: React.ReactNode;
}) {
  return (
    <section className="bg-card rounded-2xl border p-5">
      <h2 className="text-sm font-semibold">{title}</h2>
      <p className="text-muted-foreground mt-0.5 mb-4 text-xs">{desc}</p>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

export function BusinessProfileForm() {
  const { subAccountId, saPath } = useSubAccount();
  const router = useRouter();
  const searchParams = useSearchParams();
  const fromWizard = searchParams.get("from") === "wizard";
  const connectionImport = searchParams.get("import")?.trim() ?? "";
  const [content, setContent] = useState<BusinessProfileContent>(
    EMPTY_BUSINESS_PROFILE
  );
  // What is stored on the server. Every completeness number (meter "Next",
  // persona "Missing", Zack's answers) reads this, so unsaved edits never
  // change them (Prompt 76 §1).
  const [savedContent, setSavedContent] = useState<BusinessProfileContent>(
    EMPTY_BUSINESS_PROFILE
  );
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [completeness, setCompleteness] = useState(0);
  const [generating, setGenerating] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [importUrl, setImportUrl] = useState("");
  const [importing, setImporting] = useState(false);
  const [assistingField, setAssistingField] = useState<string | null>(null);
  const [mediaOpen, setMediaOpen] = useState<
    "logoUrl" | "headshotUrl" | "buyerGuideUrl" | "sellerGuideUrl" | null
  >(null);
  const [portalProfiles, setPortalProfiles] = useState({
    zillow: "",
    homes: "",
    realtor: "",
  });
  const [savingPortalProfiles, setSavingPortalProfiles] = useState(false);
  /**
   * The initial load failed, so `content` is still EMPTY_BUSINESS_PROFILE
   * rather than what's actually stored. Saving from this state PATCHes every
   * field as "" and wipes a real profile. Warning about it was not enough —
   * the button stayed armed and the destructive action stayed one click away.
   */
  const [loadFailed, setLoadFailed] = useState(false);

  // The Connections Center is the canonical place a realtor saves Zillow,
  // Homes.com and Realtor.com profiles. Carry those public URLs into this
  // review-only importer instead of making the operator paste them again.
  useEffect(() => {
    if (connectionImport) setImportUrl(connectionImport);
  }, [connectionImport]);

  useEffect(() => {
    if (!subAccountId) return;
    void fetch(`/api/sub-accounts/${subAccountId}/marketing/sources`)
      .then((res) => res.json())
      .then((data: { portalProfiles?: Partial<typeof portalProfiles> }) => {
        setPortalProfiles((current) => ({
          ...current,
          ...(data.portalProfiles ?? {}),
        }));
      })
      .catch(() => undefined);
  }, [subAccountId]);

  async function savePortalProfiles() {
    setSavingPortalProfiles(true);
    try {
      const res = await fetch(`/api/sub-accounts/${subAccountId}/marketing/sources`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ portalProfiles }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        portalProfiles?: Partial<typeof portalProfiles>;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error ?? "Could not save public profile links.");
      }
      setPortalProfiles((current) => ({
        ...current,
        ...(data.portalProfiles ?? {}),
      }));
      toast.success("Public profile links saved.");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Could not save public profile links.",
      );
    } finally {
      setSavingPortalProfiles(false);
    }
  }

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch(
          `/api/sub-accounts/${subAccountId}/business-profile`
        );
        const data = await readJson<{
          profile: BusinessProfileContent;
          importSourceUrl?: string;
          completeness: number;
        }>(res);
        if (!active) return;
        // An empty or failed body must not blank the form the operator is
        // looking at; leave the defaults and let them fill it in.
        if (!data.profile) {
          if (data.error) toast.error(data.error);
          return;
        }
        setContent({ ...EMPTY_BUSINESS_PROFILE, ...data.profile });
        setSavedContent({ ...EMPTY_BUSINESS_PROFILE, ...data.profile });
        setImportUrl(data.importSourceUrl ?? "");
        setCompleteness(data.completeness ?? 0);
      } catch {
        // Without this catch, a thrown fetch or parse rejected an un-awaited
        // IIFE: no toast, no error state, and `finally` still cleared the
        // spinner. The operator saw a blank Blueprint, assumed nothing had
        // been saved, retyped it, and overwrote real data on save. Say so.
        if (active) {
          setLoadFailed(true);
          toast.error(
            "We couldn't load your Business Blueprint. Reload before editing — saving now could overwrite what's already there."
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [subAccountId]);

  function set<K extends keyof BusinessProfileContent>(
    key: K,
    value: BusinessProfileContent[K]
  ) {
    setContent((c) => ({ ...c, [key]: value }));
  }

  async function assistField(
    field: keyof BusinessProfileContent,
    label: string
  ) {
    setAssistingField(field);
    try {
      const res = await fetch(
        `/api/sub-accounts/${subAccountId}/business-profile/assist`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ field, label, currentValue: content[field] }),
        }
      );
      const data = await readJson<{
        value?: string | null;
        message?: string;
        error?: string;
        recommended?: boolean;
      }>(res);
      if (!res.ok || (data.value !== null && typeof data.value !== "string"))
        throw new Error(data.error ?? "AI assist failed.");
      if (data.value === null) {
        openAskAssistant({
          prompt: `I am on the Business Blueprint page. Help me fill the "${label}" field. There is no approved value for this field yet, so ask me one specific question to obtain it, then tell me what to enter in that field. Do not tell me to open the Blueprint or send a screenshot. Do not invent regulated facts such as licenses, brokerage, contact details, or disclosures.`,
        });
        toast.info(`Zack can ask you for the missing ${label.toLowerCase()} details. Enter the answer in the field, then save.`);
        return;
      }
      set(field, data.value as BusinessProfileContent[typeof field]);
      toast.success(
        data.recommended
          ? `${label} filled with a recommended starting point. Review and customize before saving.`
          : `${label} drafted from your Business Blueprint. Review before saving.`
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "AI assist failed.");
    } finally {
      setAssistingField(null);
    }
  }

  // Prompt 76B §4: AI assist for list items (objections, FAQs, documents).
  // Same endpoint and screening as the other sections; the draft lands in the
  // field for the operator to edit, and nothing saves until they press Save.
  async function assistItem(
    key: "objection" | "objectionResponse" | "faqQuestion" | "faqAnswer" | "documentLabel",
    label: string,
    currentValue: string,
    apply: (value: string) => void,
    busyKey: string
  ) {
    setAssistingField(busyKey);
    try {
      const res = await fetch(
        `/api/sub-accounts/${subAccountId}/business-profile/assist`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ field: key, label, currentValue }),
        }
      );
      const data = await readJson<{ value?: string | null; message?: string; error?: string }>(res);
      if (!res.ok) throw new Error(data.error ?? "AI assist failed.");
      if (data.value === null || data.value === undefined) {
        openAskAssistant({
          prompt: `I am on the Business Blueprint page. Help me fill the "${label}" field. Ask me one specific question to obtain the missing information, then tell me what to enter. Do not ask me to open the Blueprint or send a screenshot. Do not invent regulated facts.`,
        });
        toast.info(`Zack can help you supply ${label.toLowerCase()}. Review the answer before saving.`);
        return;
      }
      apply(data.value);
      toast.success(`${label} drafted from your Business Blueprint. Review before saving.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "AI assist failed.");
    } finally {
      setAssistingField(null);
    }
  }

  const itemAssistButton = (busyKey: string, onClick: () => void) => (
    <button
      type="button"
      disabled={assistingField === (busyKey)}
      onClick={onClick}
      className="flex items-center gap-1 text-[11px] font-medium text-pink-600 hover:text-pink-700 disabled:opacity-50"
    >
      {assistingField === (busyKey) ? (
        <Loader2 className="h-3 w-3 animate-spin" />
      ) : (
        <Sparkles className="h-3 w-3" />
      )}
      AI assist
    </button>
  );

  const ai = (field: keyof BusinessProfileContent) => ({
    aiField: field,
    onAssist: assistField,
    assisting: assistingField === field,
  });

  function chooseMedia(
    field: "logoUrl" | "headshotUrl" | "buyerGuideUrl" | "sellerGuideUrl",
    asset: MediaAsset
  ) {
    if (
      (field === "logoUrl" || field === "headshotUrl") &&
      !asset.contentType.startsWith("image/")
    ) {
      toast.error("Choose an image file for this profile field.");
      return;
    }
    set(field, asset.url);
    setMediaOpen(null);
    toast.success(`${asset.name} selected.`);
  }

  function toggleService(id: (typeof SERVICE_SPECIALTIES)[number]["id"]) {
    setContent((c) => ({
      ...c,
      services: c.services.includes(id)
        ? c.services.filter((s) => s !== id)
        : [...c.services, id],
    }));
  }

  function setFaq(i: number, field: "q" | "a", value: string) {
    setContent((c) => {
      const faqs = [...c.faqs];
      faqs[i] = { ...faqs[i], [field]: value };
      return { ...c, faqs };
    });
  }

  function setObjection(
    i: number,
    field: "objection" | "response",
    value: string
  ) {
    setContent((c) => {
      const objections = [...c.objections];
      objections[i] = { ...objections[i], [field]: value };
      return { ...c, objections };
    });
  }

  function setDocument(i: number, field: "label" | "url", value: string) {
    setContent((c) => {
      const documents = [...c.documents];
      documents[i] = { ...documents[i], [field]: value };
      return { ...c, documents };
    });
  }

  async function save(): Promise<boolean> {
    // Guard here rather than only on the buttons: there are three ways to
    // reach this (Save profile, Save & Continue, and the wizard hand-off),
    // and a blanking save is not something to leave to whether every call
    // site remembered to check.
    if (loadFailed) {
      toast.error(
        "Your Blueprint didn't load, so saving now would erase what's already stored. Reload the page first."
      );
      return false;
    }

    setSaving(true);
    try {
      const res = await fetch(
        `/api/sub-accounts/${subAccountId}/business-profile`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(content),
        }
      );
      const data = await readJson<{ completeness?: number }>(res);
      if (!res.ok) throw new Error(data.error ?? "Couldn't save.");
      setSavedContent(content);
      setCompleteness(data.completeness ?? completeness);
      toast.success("Business Blueprint saved. Every AI tool now uses it.");
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save.");
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function resetBlueprint() {
    const confirmed = window.confirm(
      "Start this Business Blueprint over? The current Blueprint will be archived for recovery. Contacts, conversations, domains, media, and all other workspace data will stay unchanged."
    );
    if (!confirmed) return;

    setResetting(true);
    try {
      const res = await fetch(
        `/api/sub-accounts/${subAccountId}/business-profile`,
        { method: "DELETE" }
      );
      const data = await readJson<{
        profile?: BusinessProfileContent;
        completeness?: number;
      }>(res);
      if (!res.ok || !data.profile)
        throw new Error(data.error ?? "Couldn't reset the Blueprint.");
      setContent({ ...EMPTY_BUSINESS_PROFILE, ...data.profile });
      setSavedContent({ ...EMPTY_BUSINESS_PROFILE, ...data.profile });
      setImportUrl("");
      setCompleteness(data.completeness ?? 0);
      toast.success(
        "Business Blueprint reset to a clean slate. The previous version was archived."
      );
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Couldn't reset the Blueprint."
      );
    } finally {
      setResetting(false);
    }
  }

  async function importPublicProfile() {
    const urls = (importUrl.match(/https?:\/\/[^\s]+/gi) ?? []).map((url) =>
      url.replace(/[),.;]+$/g, "")
    );
    if (urls.length === 0) {
      toast.error("Add your website or public business profile link first.");
      return;
    }
    if (urls.length > 5) {
      toast.error("Import up to five public profile links at a time.");
      return;
    }
    setImporting(true);
    try {
      let imported = 0;
      const failures: string[] = [];
      // Each source contributes verified facts. Keep the union of those
      // facts instead of letting the last response erase earlier fields.
      // Multi-source imports are additive. Start with the current draft so a
      // retry or a second/third link cannot erase approved facts or selected
      // media, then fill only fields that are still blank.
      let mergedProfile: BusinessProfileContent = { ...content, services: [...content.services] };
      const mergeImportedProfile = (
        incoming: BusinessProfileContent
      ): BusinessProfileContent => {
        const merged = { ...mergedProfile };
        for (const key of Object.keys(EMPTY_BUSINESS_PROFILE) as Array<
          keyof BusinessProfileContent
        >) {
          const value = incoming[key];
          if (key === "services") {
            merged.services = Array.from(
              new Set([
                ...(merged.services ?? []),
                ...incoming.services,
              ])
            );
          } else if (
            key === "agentName" &&
            typeof value === "string" &&
            (value.trim().toLowerCase() === incoming.brokerage.trim().toLowerCase() ||
              isLikelyOrganizationName(value))
          ) {
            // A business name is not evidence of the individual agent's name.
            continue;
          } else if (
            typeof value === "string" &&
            value.trim() &&
            !String(merged[key] ?? "").trim()
          ) {
            (merged[key] as string) = value;
          }
        }
        return merged;
      };
      for (const url of urls) {
        const res = await fetch(
          `/api/sub-accounts/${subAccountId}/business-profile/import`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ url, platform: "website" }),
          }
        );
        const data = await readJson<{
          profile?: BusinessProfileContent;
          importedProfile?: BusinessProfileContent;
          completeness?: number;
          extractionMode?: "ai" | "source-reader";
        }>(res);
        if (!res.ok || !data.profile) {
          failures.push(data.error ?? `Could not import ${url}.`);
          continue;
        }
        imported += 1;
        mergedProfile = mergeImportedProfile(
          data.importedProfile ?? data.profile
        );
        setContent(mergedProfile);
      }
      if (imported === 0) {
        throw new Error(failures[0] ?? "Could not import those pages.");
      }
      const finalCompleteness = businessProfileCompleteness(mergedProfile);
      const draftGaps = launchEssentialGaps(mergedProfile);
      if (failures.length > 0) {
        toast.warning(
          `${imported} ${imported === 1 ? "page" : "pages"} imported; ${failures.length} could not be read. Review the draft, then save.`
        );
      } else if (finalCompleteness === 100) {
        toast.success(
          `${imported} ${imported === 1 ? "page" : "pages"} imported from the public source. Review the verified details, then save to approve.`
        );
      } else {
        toast.warning(
          `${imported} ${imported === 1 ? "page" : "pages"} read. This draft has ${finalCompleteness}% of launch essentials. Still needed: ${draftGaps.join(", ")}. Review the draft, then save to update progress.`
        );
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Import failed.");
    } finally {
      setImporting(false);
    }
  }

  async function importProfileExport(file: File | undefined) {
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      toast.error("Keep the profile export under 2 MB.");
      return;
    }
    try {
      const imported = normalizeProfileExport(await file.text());
      const importedKeys = Object.keys(imported) as Array<keyof BusinessProfileContent>;
      if (importedKeys.length === 0) {
        toast.error(
          "No supported profile fields were found. Use a JSON, CSV, or field=value export with name, brokerage, contact, license, or service details."
        );
        return;
      }
      const next = { ...content, services: [...content.services] };
      for (const key of importedKeys) {
        if (key === "services") {
          next.services = Array.from(
            new Set([...next.services, ...(imported.services ?? [])])
          );
        } else if (!String(next[key] ?? "").trim()) {
          (next[key] as string) = String(imported[key] ?? "");
        }
      }
      setContent(next);
      toast.success(
        `${importedKeys.length} profile field${importedKeys.length === 1 ? "" : "s"} imported for review. Save the Blueprint when it looks right.`
      );
    } catch {
      toast.error(
        "We couldn't read that export. Use a JSON, CSV, or field=value file from the portal."
      );
    }
  }

  async function generatePersona() {
    // Prompt 76A §2: never present an assistant built from an incomplete
    // Blueprint as complete. Name what is missing and require an explicit OK.
    const draftMissing = launchEssentialGaps(content);
    const identityNeedsReview = Boolean(
      content.agentName.trim() &&
      content.brokerage.trim() &&
      content.agentName.trim().toLowerCase() === content.brokerage.trim().toLowerCase()
    );
    if (draftMissing.length || identityNeedsReview) {
      const proceed = window.confirm(
        `${identityNeedsReview ? "Your name and brokerage match. Check that Your name is the individual agent's name.\n\n" : ""}` +
          `${draftMissing.length ? `Your Business Blueprint draft is still missing: ${draftMissing.join(", ")}.\n\n` : ""}` +
          "Generating now saves this draft and writes the assistant from those details. Generate anyway?"
      );
      if (!proceed) return;
    }
    setGenerating(true);
    try {
      // Save first so the generator reads the freshest profile.
      const ok = await save();
      if (!ok) return;
      const res = await fetch(
        `/api/sub-accounts/${subAccountId}/business-profile/generate-persona`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ apply: true }),
        }
      );
      const data = await readJson<{ ok?: boolean; usedFields?: string[]; skippedStarterFields?: string[] }>(res);
      if (!res.ok) throw new Error(data.error ?? "Couldn't generate.");
      toast.success(
        `AI persona generated and applied. Written from: ${(data.usedFields ?? []).join(", ") || "your Blueprint"}.` +
          (data.skippedStarterFields?.length ? ` Skipped example text in: ${data.skippedStarterFields.join(", ")}.` : "")
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't generate.");
    } finally {
      setGenerating(false);
    }
  }

  // Starter/example text counts as empty everywhere (Prompt 70 B4).
  const starterFields = templateFields(content);
  const real = withoutTemplates(content);
  // ONE ordered list of what is still missing, computed from SAVED state
  // only (Prompt 76 §1). The meter's "Next" line is its first three items;
  // the persona's "Missing" line is the whole list.
  // Exactly LAUNCH_ESSENTIALS (8 items, disclosure included), in order.
  const blueprintMissing: string[] = launchEssentialGaps(savedContent);
  const completionNextSteps = blueprintMissing;

  // Persona disclosure (Prompt 71 #7): shown BEFORE generating.
  const personaSources = (Object.keys(TEMPLATE_FIELD_LABELS) as (keyof BusinessProfileContent)[])
    .filter((k) => String(real[k] ?? "").trim())
    .map((k) => TEMPLATE_FIELD_LABELS[k]!);
  // The same launch-essential gaps the meter reads (Prompt 73 §3), plus
  // starter text on non-essential fields that the persona will skip.
  const personaGaps = launchEssentialGaps(content);

  function handleGoogleProfileImported(
    importedProfile: Partial<BusinessProfileContent>
  ) {
    // Merge (never wipe typed fields) and remember Google's values so each
    // field can show its source and any divergence (Prompt 72 §4).
    const fromGoogle: Record<string, string> = {};
    for (const [k, v] of Object.entries(importedProfile)) {
      if (typeof v === "string" && v.trim()) fromGoogle[k] = v.trim();
    }
    // Only the fields the user ticked arrive here; they stay unsaved until Save.
    setContent((c) => ({
      ...c,
      ...fromGoogle,
      googleSource: { ...(c.googleSource ?? {}), ...fromGoogle },
      googleImportedAt: new Date().toISOString(),
    } as BusinessProfileContent));
    toast.success(
      "Pulled from your Google profile. Review the labelled fields, then save."
    );
  }

  if (loading) {
    return (
      <div className="text-muted-foreground flex h-64 items-center justify-center">
        <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading your profile…
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-24">
      {/* Header */}
      <div className="rounded-2xl border bg-gradient-to-br from-[#1b3d7a] to-[#16305f] p-6 text-white">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2">
            <BookOpen className="h-5 w-5" />
            <h1 className="text-xl font-bold">Your Business Blueprint</h1>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="shrink-0 border-white/30 bg-white/10 text-white hover:bg-white/20 hover:text-white"
            onClick={() => setPreviewOpen(true)}
          >
            <Eye className="mr-1.5 h-3.5 w-3.5" />
            Preview what AgentStack knows
          </Button>
        </div>
        <p className="mt-2 max-w-2xl text-sm text-blue-100/90">
          Tell us about your business once. This is your AgentStack Knowledge
          Base. Reach 100% with the launch essentials; add optional details
          later only when they are useful to your business.
        </p>
        <div className="mt-4">
          <div className="flex items-center justify-between text-xs text-blue-100/80">
            <span>Saved launch-ready essentials</span>
            <span>{completeness}%</span>
          </div>
          <div className="mt-1 h-2 overflow-hidden rounded-full bg-white/20">
            <div
              className="h-full rounded-full bg-white transition-all"
              style={{ width: `${completeness}%` }}
            />
          </div>
        </div>
      </div>

      {completeness < 100 ? (
        <section className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 dark:border-amber-900 dark:bg-amber-950/20">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <p className="text-sm font-semibold">You’re not stuck — Zack can finish this with you.</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Complete the next item below, or ask Zack for a step-by-step walkthrough. Your draft stays editable and nothing is published until you save it.
              </p>
              {completionNextSteps.length > 0 && (
                <p className="mt-2 text-xs font-medium text-amber-900 dark:text-amber-200">
                  Next: {completionNextSteps.slice(0, 3).join(" · ")}
                </p>
              )}
            </div>
            <Button
              type="button"
              variant="outline"
              className="shrink-0"
              onClick={() =>
                openAskAssistant({
                  prompt: `I am on the Business Blueprint page. My saved profile is ${completeness}% complete. In my current draft, the missing launch essentials are: ${launchEssentialGaps(content).join(", ") || "none"}. Ask me one question about the first missing field, then tell me exactly which Blueprint field to fill in. If the draft has no missing fields, tell me to review it and click Save profile. Do not tell me to open the Blueprint or ask for a screenshot. Do not invent regulated facts such as license numbers, brokerage, contact details, or disclosures.`,
                })
              }
            >
              <Sparkles className="mr-1.5 h-4 w-4" /> Ask Zack to guide me
            </Button>
          </div>
        </section>
      ) : (
        <section className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 text-sm text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/20 dark:text-emerald-200">
          <div className="flex items-center gap-2 font-semibold"><Check className="h-4 w-4" /> Blueprint launch essentials are complete.</div>
          <p className="mt-1 text-xs">Review your profile, then save it. Zack remains available from the header whenever you want help.</p>
        </section>
      )}

      {starterFields.length > 0 && (
        <section className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-100" data-testid="starter-content">
          <p className="font-semibold">Starter content — still the example text</p>
          <p className="mt-1 text-xs">These fields hold our example wording, not your details. They count as empty and AgentStack&apos;s AI ignores them until you replace them:</p>
          <p className="mt-2 text-xs font-medium">{starterFields.map((k) => TEMPLATE_FIELD_LABELS[k] ?? k).join(" · ")}</p>
        </section>
      )}

      <section className="rounded-2xl border border-blue-200 bg-blue-50/60 p-5 dark:border-blue-900 dark:bg-blue-950/20">
        <div className="flex items-start gap-3">
          <Globe2 className="mt-0.5 h-5 w-5 shrink-0 text-blue-600" />
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-semibold">
              Save time with AI-assisted setup
            </h2>
            <p className="text-muted-foreground mt-1 text-xs">
              Paste your website, brokerage page, Zillow, Realtor.com, or
              Homes.com profile. AgentStack will prefill only details it can
              verify. Nothing is published, and you approve the draft before it
              becomes your trusted profile.
            </p>
            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <input
                type="url"
                value={importUrl}
                onChange={(event) => setImportUrl(event.target.value)}
                placeholder="Paste one or more public website or profile links"
                className={`${input} flex-1`}
              />
              <Button
                type="button"
                onClick={importPublicProfile}
                disabled={importing}
              >
                {importing ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="mr-2 h-4 w-4" />
                )}
                Use AI to prefill
              </Button>
            </div>
            <div className="mt-3 rounded-xl border border-dashed p-3">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-xs font-medium">Have a portal export?</p>
                  <p className="text-muted-foreground mt-0.5 text-[11px]">
                    Upload a JSON, CSV, TXT, or HTML export from Zillow,
                    Homes.com, or Realtor.com. It stays on this screen until
                    you review and save it.
                  </p>
                </div>
                <label className="inline-flex shrink-0 cursor-pointer items-center justify-center rounded-lg border px-3 py-2 text-xs font-medium hover:bg-muted">
                  <Upload className="mr-1.5 h-3.5 w-3.5" />
                  Upload export
                  <input
                    type="file"
                    accept=".json,.csv,.txt,.html,text/plain,text/csv,application/json,text/html"
                    className="sr-only"
                    onChange={(event) => {
                      void importProfileExport(event.target.files?.[0]);
                      event.currentTarget.value = "";
                    }}
                  />
                </label>
              </div>
            </div>
            <p className="text-muted-foreground mt-2 text-[11px]">
              License, brokerage, contact, and service-area details are never
              guessed. Complete any missing fields below for a consistent,
              search-ready profile.
            </p>
          </div>
        </div>
      </section>

      <Section
        title="Public profiles"
        desc="Save the public profile pages people use to find you. These are reference links, not integrations, and AgentStack does not sync with these sites."
      >
        <div className="grid gap-4 sm:grid-cols-3">
          {([
            ["zillow", "Zillow profile", "https://www.zillow.com/profile/..."],
            ["homes", "Homes.com profile", "https://www.homes.com/..."],
            ["realtor", "Realtor.com profile", "https://www.realtor.com/..."],
          ] as const).map(([key, label, placeholder]) => (
            <Field key={key} label={label}>
              <input
                type="url"
                className={input}
                value={portalProfiles[key]}
                onChange={(event) =>
                  setPortalProfiles((current) => ({
                    ...current,
                    [key]: event.target.value,
                  }))
                }
                placeholder={placeholder}
              />
              {portalProfiles[key] ? (
                <a
                  href={portalProfiles[key]}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-1 inline-flex items-center gap-1 text-[11px] text-primary underline"
                >
                  View public profile <ExternalLink className="h-3 w-3" />
                </a>
              ) : null}
            </Field>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            onClick={savePortalProfiles}
            disabled={savingPortalProfiles}
          >
            {savingPortalProfiles ? "Saving…" : "Save public profile links"}
          </Button>
        </div>
      </Section>

      {/* Google OAuth Import */}
      <GoogleOAuthImport onProfileImported={handleGoogleProfileImported} currentProfile={content} refreshLabel={content.googleImportedAt || content.googleSource ? "Refresh from Google" : undefined} />

      {/* 1. Agent profile */}
      <Section title="1. About you" desc="Who you are and how leads reach you.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Business legal name">
            <input
              className={input}
              value={content.businessLegalName}
              onChange={(e) => set("businessLegalName", e.target.value)}
              placeholder="Legal business name, or your full name as a sole proprietor"
            />
          </Field>
          <Field label="Your name" {...ai("agentName")}>
            <input
              className={input}
              value={content.agentName}
              onChange={(e) => set("agentName", e.target.value)}
              placeholder="Your full name"
            />
            <GoogleNote value={content.agentName} google={content.googleSource?.agentName} onUseGoogle={() => set("agentName", content.googleSource?.agentName ?? "")} />
          </Field>
          <Field label="Professional title" {...ai("title")}>
            <input
              className={input}
              value={content.title}
              onChange={(e) => set("title", e.target.value)}
              placeholder="Realtor®, Broker Associate"
            />
          </Field>
          <Field label="Brokerage" {...ai("brokerage")}>
            <input
              className={input}
              value={content.brokerage}
              onChange={(e) => set("brokerage", e.target.value)}
              placeholder="Your brokerage"
            />
            <GoogleNote value={content.brokerage} google={content.googleSource?.brokerage} onUseGoogle={() => set("brokerage", content.googleSource?.brokerage ?? "")} />
          </Field>
          {content.agentName.trim() && content.brokerage.trim() && content.agentName.trim().toLowerCase() === content.brokerage.trim().toLowerCase() && (
            <p className="sm:col-span-2 text-xs text-amber-800" role="alert">
              Your name and brokerage match. Check that “Your name” is the individual agent’s name before saving.
            </p>
          )}
          <Field label="Licensed in (states)" {...ai("licenseStates")}>
            <input
              className={input}
              value={content.licenseStates}
              onChange={(e) => set("licenseStates", e.target.value)}
              placeholder="NJ, NY"
            />
          </Field>
          <Field label="License number" {...ai("licenseNumber")}>
            <input
              className={input}
              value={content.licenseNumber}
              onChange={(e) => set("licenseNumber", e.target.value)}
              placeholder="1234567"
            />
          </Field>
          <Field label="Authorized representative (a person)" hint="The person who signs registrations such as texting (A2P). A person's full name, not the business name.">
            <input className={input} value={content.representativeName} onChange={(e) => set("representativeName", e.target.value)} placeholder="Your full name" />
            <GoogleNote value={content.representativeName} google={content.googleSource?.representativeName} onUseGoogle={() => set("representativeName", content.googleSource?.representativeName ?? "")} />
          </Field>
          <Field label="Office street address">
            <input className={input} value={content.officeStreet} onChange={(e) => set("officeStreet", e.target.value)} placeholder="Street and suite" />
            <GoogleNote value={content.officeStreet} google={content.googleSource?.officeStreet} onUseGoogle={() => set("officeStreet", content.googleSource?.officeStreet ?? "")} />
          </Field>
          <Field label="Office city, state and ZIP">
            <div className="flex gap-2">
              <input className={input} value={content.officeCity} onChange={(e) => set("officeCity", e.target.value)} placeholder="City" />
              <input className={`${input} w-20`} value={content.officeState} maxLength={2} onChange={(e) => set("officeState", e.target.value.toUpperCase())} placeholder="ST" />
              <input className={`${input} w-24`} value={content.officeZip} inputMode="numeric" maxLength={10} onChange={(e) => set("officeZip", e.target.value)} placeholder="ZIP" />
            </div>
          </Field>
          <Field label="Phone" {...ai("phone")}>
            <input
              className={input}
              value={content.phone}
              onChange={(e) => set("phone", e.target.value)}
              placeholder="(555) 123-4567"
            />
            <GoogleNote value={content.phone} google={content.googleSource?.phone} onUseGoogle={() => set("phone", content.googleSource?.phone ?? "")} />
          </Field>
          <Field label="Email" {...ai("email")}>
            <input
              className={input}
              value={content.email}
              onChange={(e) => set("email", e.target.value)}
              placeholder="name@example.com"
            />
          </Field>
          <Field label="Website" {...ai("website")}>
            <input
              className={input}
              value={content.website}
              onChange={(e) => set("website", e.target.value)}
              placeholder="https://your-website"
            />
            <GoogleNote value={content.website} google={content.googleSource?.website} onUseGoogle={() => set("website", content.googleSource?.website ?? "")} />
          </Field>
          <Field label="Languages spoken" {...ai("languages")}>
            <input
              className={input}
              value={content.languages}
              onChange={(e) => set("languages", e.target.value)}
              placeholder="English, Spanish"
            />
          </Field>
        </div>
      </Section>

      {/* 2. Brand DNA */}
      <Section
        title="2. Your brand DNA"
        desc="The identity every AI interaction, website, and marketing asset should carry — who you serve, how it should feel, and what you promise."
      >
        <Field
          label="Client experience"
          hint="The emotional experience every AI interaction should create."
          {...ai("clientExperience")}
        >
          <textarea
            rows={2}
            className={input}
            value={content.clientExperience}
            onChange={(e) => set("clientExperience", e.target.value)}
            placeholder="Every interaction should feel calm, confident, and personally attentive — like working with a trusted friend who happens to be a real estate expert."
          />
        </Field>
        <Field
          label="Ideal client profile"
          hint="Who this business serves — gives every AI response, website, and marketing asset a clear audience."
          {...ai("idealClientProfile")}
        >
          <textarea
            rows={2}
            className={input}
            value={content.idealClientProfile}
            onChange={(e) => set("idealClientProfile", e.target.value)}
            placeholder="Busy professionals age 30–45 buying their first or second home in Fairfield County — value-driven, not price-obsessed."
          />
        </Field>
        <Field
          label="Client promise"
          hint="One sentence. The commitment that stays consistent across every touchpoint."
          {...ai("clientPromise")}
        >
          <input
            className={input}
            value={content.clientPromise}
            onChange={(e) => set("clientPromise", e.target.value)}
            placeholder="Every client gets a same-day response and zero surprises at closing."
          />
        </Field>
      </Section>

      {/* 3. Market areas */}
      <Section
        title="3. Your market"
        desc="Where you work and what you specialize in — so the AI never sends a lead to the wrong town."
      >
        <Field
          label="Service areas (towns / neighborhoods)"
          hint="List the places you serve, separated by commas."
          {...ai("serviceAreas")}
        >
          <textarea
            rows={2}
            className={input}
            value={content.serviceAreas}
            onChange={(e) => set("serviceAreas", e.target.value)}
            placeholder="Maplewood, South Orange, Millburn, Montclair"
          />
            <GoogleNote value={content.serviceAreas} google={content.googleSource?.serviceAreas} onUseGoogle={() => set("serviceAreas", content.googleSource?.serviceAreas ?? "")} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Typical price ranges" {...ai("priceRanges")}>
            <input
              className={input}
              value={content.priceRanges}
              onChange={(e) => set("priceRanges", e.target.value)}
              placeholder="$400k–$1.2M"
            />
          </Field>
          <Field label="Specialties / niche" {...ai("specialties")}>
            <input
              className={input}
              value={content.specialties}
              onChange={(e) => set("specialties", e.target.value)}
              placeholder="Historic homes, first-time buyers"
            />
            <GoogleNote value={content.specialties} google={content.googleSource?.specialties} onUseGoogle={() => set("specialties", content.googleSource?.specialties ?? "")} />
          </Field>
        </div>
      </Section>

      {/* 3. Services */}
      <Section
        title="4. What you offer"
        desc="Pick the services you provide. This drives which funnels and follow-up plans AgentStack recommends."
      >
        <div className="flex flex-wrap gap-2">
          {SERVICE_SPECIALTIES.map((s) => {
            const on = content.services.includes(s.id);
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => toggleService(s.id)}
                className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                  on
                    ? "border-[#1b3d7a] bg-[#1b3d7a] text-white"
                    : "text-muted-foreground hover:border-foreground/30"
                }`}
              >
                {on ? <Check className="mr-1 inline h-3 w-3" /> : null}
                {s.label}
              </button>
            );
          })}
        </div>
      </Section>

      {/* 4. Brand voice */}
      <Section
        title="5. Your voice"
        desc="How should the AI sound when it speaks for you?"
      >
        <div className="grid gap-2 sm:grid-cols-3">
          {BRAND_VOICES.map((v) => {
            const on = content.brandVoice === v.id;
            return (
              <button
                key={v.id}
                type="button"
                onClick={() => set("brandVoice", v.id)}
                className={`rounded-xl border p-3 text-left transition-colors ${
                  on
                    ? "border-[#1b3d7a] bg-[#1b3d7a]/5"
                    : "hover:border-foreground/30"
                }`}
              >
                <span className="flex items-center gap-1.5 text-sm font-medium">
                  {on ? <Check className="h-3.5 w-3.5 text-[#1b3d7a]" /> : null}
                  {v.label}
                </span>
                <span className="text-muted-foreground mt-0.5 block text-[11px]">
                  {v.blurb}
                </span>
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() => set("brandVoice", "")}
          aria-pressed={content.brandVoice === ""}
          className={`mt-2 rounded-xl border px-3 py-2 text-left text-xs transition-colors ${
            content.brandVoice === ""
              ? "border-[#1b3d7a] bg-[#1b3d7a]/5 font-medium"
              : "text-muted-foreground hover:border-foreground/30"
          }`}
        >
          {content.brandVoice === "" ? "✓ " : ""}No voice chosen — clear this field
        </button>
      </Section>

      {/* 5. Business rules */}
      <Section
        title="6. How you work"
        desc="Your availability and how you want leads handled."
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Business hours" {...ai("businessHours")}>
            <input
              className={input}
              value={content.businessHours}
              onChange={(e) => set("businessHours", e.target.value)}
              placeholder="Mon–Fri 9–6, Sat by appointment"
            />
            <GoogleNote value={content.businessHours} google={content.googleSource?.businessHours} onUseGoogle={() => set("businessHours", content.googleSource?.businessHours ?? "")} />
          </Field>
          <Field label="Lead response preference" {...ai("responsePreference")}>
            <input
              className={input}
              value={content.responsePreference}
              onChange={(e) => set("responsePreference", e.target.value)}
              placeholder="Text first, then call within an hour"
            />
          </Field>
        </div>
        <Field
          label="Google Business Profile"
          hint="Optional: save your public profile link so Zack and your website workflows can reference it."
        >
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              className={`${input} flex-1`}
              type="url"
              value={content.googleBusinessProfileUrl}
              onChange={(event) => set("googleBusinessProfileUrl", event.target.value)}
              placeholder="https://g.page/your-business"
            />
            <Button
              type="button"
              variant="outline"
              render={
                <a
                  href="https://business.google.com/"
                  target="_blank"
                  rel="noreferrer"
                />
              }
            >
              Open Google Business Profile
            </Button>
          </div>
        </Field>
        <Field
          label="Hand off to a human when…"
          hint="When should the AI stop and get you involved?"
          {...ai("handoffRules")}
        >
          <textarea
            rows={2}
            className={input}
            value={content.handoffRules}
            onChange={(e) => set("handoffRules", e.target.value)}
            placeholder="The lead is ready to make an offer, or asks for legal/contract details."
          />
        </Field>
        <Field label="Alert me (escalate) when…" {...ai("escalationRules")}>
          <textarea
            rows={2}
            className={input}
            value={content.escalationRules}
            onChange={(e) => set("escalationRules", e.target.value)}
            placeholder="A hot lead wants a same-day showing, or someone is upset."
          />
        </Field>
      </Section>

      {/* 6. Lead qualification */}
      <Section
        title="7. Qualifying leads"
        desc="What the AI should find out to tell a serious lead from a tire-kicker."
      >
        <Field
          label="Qualification questions / criteria"
          {...ai("qualificationRules")}
        >
          <textarea
            rows={3}
            className={input}
            value={content.qualificationRules}
            onChange={(e) => set("qualificationRules", e.target.value)}
            placeholder="Budget, timeline to buy/sell, financing or pre-approval status, property type, and motivation."
          />
        </Field>
      </Section>

      {/* 7. Compliance */}
      <Section
        title="8. Compliance guardrails"
        desc="Rules the AI will never break. Recommended to keep both on."
      >
        <ToggleRow
          label="Enforce Fair Housing"
          hint="The AI never steers or references protected characteristics."
          checked={content.fairHousing}
          onChange={(v) => set("fairHousing", v)}
        />
        <ToggleRow
          label="No legal, tax, or financial advice"
          hint="The AI defers to a licensed professional instead."
          checked={content.noLegalTaxAdvice}
          onChange={(v) => set("noLegalTaxAdvice", v)}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Brokerage disclosure (if required)"
            {...ai("brokerageDisclosure")}
          >
            <input
              className={input}
              value={content.brokerageDisclosure}
              onChange={(e) => set("brokerageDisclosure", e.target.value)}
              placeholder="Your required disclosure: your name, your brokerage and your license number"
            />
            <StarterFlag show={starterFields.includes("brokerageDisclosure")} />
          </Field>
          <Field label="Opt-out language" {...ai("optOutLanguage")}>
            <input
              className={input}
              value={content.optOutLanguage}
              onChange={(e) => set("optOutLanguage", e.target.value)}
              placeholder="Reply STOP to opt out."
            />
          </Field>
        </div>
      </Section>

      {/* 8. Assets */}
      <Section
        title="9. Your assets"
        desc="Bio, links, and vendors the AI can reference and share."
      >
        <Field label="Short bio" {...ai("bio")}>
          <textarea
            rows={3}
            className={input}
            value={content.bio}
            onChange={(e) => set("bio", e.target.value)}
            placeholder="A few sentences about you and your business, in your own words"
          />
            <GoogleNote value={content.bio} google={content.googleSource?.bio} onUseGoogle={() => set("bio", content.googleSource?.bio ?? "")} />
            <StarterFlag show={starterFields.includes("bio")} />
        </Field>
        <Field label="Professional headshot">
          {content.headshotUrl ? (
            <div className="flex items-center gap-3 rounded-lg border bg-muted/20 p-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={content.headshotUrl}
                alt="Professional headshot preview"
                className="h-16 w-16 rounded-md object-cover"
              />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">Uploaded headshot selected</p>
                <p className="text-xs text-muted-foreground">Stored in your approved Media Library.</p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => set("headshotUrl", "")}
                aria-label="Remove professional headshot"
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          ) : (
            <p className="rounded-lg border border-dashed p-3 text-xs text-muted-foreground">
              No headshot uploaded yet. Upload one or choose an approved image from your Media Library.
            </p>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-2"
            onClick={() => setMediaOpen("headshotUrl")}
          >
            <Upload className="mr-1.5 h-3.5 w-3.5" />
            Upload or choose from Media Library
          </Button>
        </Field>
        <Field
          label="Brand logo sheet"
          hint="The approved logo reference your AI tools and website workflows should use."
        >
          {content.logoUrl ? (
            <div className="flex items-center gap-3 rounded-lg border bg-muted/20 p-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={content.logoUrl}
                alt="Brand logo preview"
                className="h-16 w-16 rounded-md object-contain bg-white p-1"
              />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">Uploaded brand logo selected</p>
                <p className="text-xs text-muted-foreground">Stored in your approved Media Library.</p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => set("logoUrl", "")}
                aria-label="Remove brand logo"
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          ) : (
            <p className="rounded-lg border border-dashed p-3 text-xs text-muted-foreground">
              No logo uploaded yet. Upload one or choose an approved image from your Media Library.
            </p>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-2"
            onClick={() => setMediaOpen("logoUrl")}
          >
            <Upload className="mr-1.5 h-3.5 w-3.5" />
            Upload or choose from Media Library
          </Button>
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Buyer guide link">
            <input
              className={input}
              value={content.buyerGuideUrl}
              onChange={(e) => set("buyerGuideUrl", e.target.value)}
              placeholder="https://…/buyer-guide.pdf"
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-2"
              onClick={() => setMediaOpen("buyerGuideUrl")}
            >
              <Upload className="mr-1.5 h-3.5 w-3.5" />
              Upload or choose
            </Button>
          </Field>
          <Field label="Seller guide link">
            <input
              className={input}
              value={content.sellerGuideUrl}
              onChange={(e) => set("sellerGuideUrl", e.target.value)}
              placeholder="https://…/seller-guide.pdf"
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-2"
              onClick={() => setMediaOpen("sellerGuideUrl")}
            >
              <Upload className="mr-1.5 h-3.5 w-3.5" />
              Upload or choose
            </Button>
          </Field>
        </div>
        <Field
          label="Preferred vendors"
          hint="Lenders, attorneys, inspectors, photographers the AI can recommend."
          {...ai("vendors")}
        >
          <textarea
            rows={2}
            className={input}
            value={content.vendors}
            onChange={(e) => set("vendors", e.target.value)}
            placeholder="Your preferred lender, inspector, attorney and other partners"
          />
            <StarterFlag show={starterFields.includes("vendors")} />
        </Field>
        <Field label="Testimonials" {...ai("testimonials")}>
          <textarea
            rows={2}
            className={input}
            value={content.testimonials}
            onChange={(e) => set("testimonials", e.target.value)}
            placeholder="Paste a real client quote and who said it"
          />
            <StarterFlag show={starterFields.includes("testimonials")} />
        </Field>
      </Section>

      {/* 9. Buyer & seller process */}
      <Section
        title="10. Buyer & seller process"
        desc="What happens after someone inquires — the AI uses this to explain next steps and write on-brand listing copy."
      >
        <Field
          label="Buyer process"
          hint="Walk through what a buyer lead can expect, step by step."
          {...ai("buyerProcess")}
        >
          <textarea
            rows={3}
            className={input}
            value={content.buyerProcess}
            onChange={(e) => set("buyerProcess", e.target.value)}
            placeholder="We start with a quick call to understand your budget and timeline, then set up a search and schedule showings within 48 hours."
          />
        </Field>
        <Field
          label="Seller process"
          hint="Walk through what a seller lead can expect, step by step."
          {...ai("sellerProcess")}
        >
          <textarea
            rows={3}
            className={input}
            value={content.sellerProcess}
            onChange={(e) => set("sellerProcess", e.target.value)}
            placeholder="We start with a free valuation and walkthrough, then prep a listing plan and target an on-market date within 2 weeks."
          />
        </Field>
        <Field
          label="Listing description style"
          hint="How should AI-written listing descriptions sound?"
          {...ai("listingCopyStyle")}
        >
          <textarea
            rows={2}
            className={input}
            value={content.listingCopyStyle}
            onChange={(e) => set("listingCopyStyle", e.target.value)}
            placeholder="Warm and specific — lead with the best feature, avoid clichés like 'must see', always mention the neighborhood."
          />
        </Field>
      </Section>

      {/* 10. Objections */}
      <Section
        title="11. Objections"
        desc="Common pushback and your approved response. The AI uses these to handle objections the way you would."
      >
        <div className="space-y-3">
          {content.objections.map((o, i) => (
            <div key={i} className="rounded-xl border p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-muted-foreground text-xs font-medium">
                  Objection {i + 1}
                </span>
                <button
                  onClick={() =>
                    set(
                      "objections",
                      content.objections.filter((_, idx) => idx !== i)
                    )
                  }
                  className="text-muted-foreground hover:text-red-500"
                  aria-label="Remove objection"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
              <input
                className={`${input} mb-2`}
                value={o.objection}
                onChange={(e) => setObjection(i, "objection", e.target.value)}
                placeholder="Objection — e.g. I want to wait for rates to drop."
              />
              <div className="mb-1 flex justify-end">
                {itemAssistButton(`objection-${i}`, () =>
                  assistItem("objection", "Objection", o.objection, (v) => setObjection(i, "objection", v), `objection-${i}`)
                )}
              </div>
              <textarea
                rows={2}
                className={input}
                value={o.response}
                onChange={(e) => setObjection(i, "response", e.target.value)}
                placeholder="Approved response — e.g. Totally fair — here's what waiting could cost you in this market..."
              />
              <div className="mt-1 flex justify-end">
                {itemAssistButton(`objection-response-${i}`, () =>
                  assistItem("objectionResponse", "Approved response", o.response, (v) => setObjection(i, "response", v), `objection-response-${i}`)
                )}
              </div>
            </div>
          ))}
          {content.objections.length < MAX_LIST_ITEMS ? (
            <button
              onClick={() =>
                set("objections", [
                  ...content.objections,
                  { objection: "", response: "" },
                ])
              }
              className="flex items-center gap-1 text-xs font-medium text-[#1b3d7a] hover:underline"
            >
              <Plus className="h-3.5 w-3.5" /> Add an objection
            </button>
          ) : null}
        </div>
      </Section>

      {/* 11. Documents */}
      <Section
        title="12. Documents"
        desc="Links the AI can share — comp sheets, disclosures, checklists, anything beyond the buyer/seller guides above."
      >
        <div className="space-y-3">
          {content.documents.map((d, i) => (
            <div key={i} className="rounded-xl border p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-muted-foreground text-xs font-medium">
                  Document {i + 1}
                </span>
                <button
                  onClick={() =>
                    set(
                      "documents",
                      content.documents.filter((_, idx) => idx !== i)
                    )
                  }
                  className="text-muted-foreground hover:text-red-500"
                  aria-label="Remove document"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
              <input
                className={`${input} mb-2`}
                value={d.label}
                onChange={(e) => setDocument(i, "label", e.target.value)}
                placeholder="Label — e.g. Pre-listing checklist"
              />
              <div className="mb-1 flex justify-end">
                {itemAssistButton(`document-label-${i}`, () =>
                  assistItem("documentLabel", "Label", d.label, (v) => setDocument(i, "label", v), `document-label-${i}`)
                )}
              </div>
              <input
                className={input}
                value={d.url}
                onChange={(e) => setDocument(i, "url", e.target.value)}
                placeholder="https://…/checklist.pdf"
              />
            </div>
          ))}
          {content.documents.length < MAX_LIST_ITEMS ? (
            <button
              onClick={() =>
                set("documents", [...content.documents, { label: "", url: "" }])
              }
              className="flex items-center gap-1 text-xs font-medium text-[#1b3d7a] hover:underline"
            >
              <Plus className="h-3.5 w-3.5" /> Add a document
            </button>
          ) : null}
        </div>
      </Section>

      {/* 12. Your scripts */}
      <Section
        title="13. Your scripts"
        desc="For your own reference — not sent to leads. Cold-call openers, listing presentation talk tracks, anything in your own voice."
      >
        <Field label="Scripts" {...ai("scripts")}>
          <textarea
            rows={4}
            className={input}
            value={content.scripts}
            onChange={(e) => set("scripts", e.target.value)}
            placeholder="Your own opening lines for calls and texts"
          />
            <StarterFlag show={starterFields.includes("scripts")} />
        </Field>
      </Section>

      {/* 13. FAQs */}
      <Section
        title="14. FAQs"
        desc="Approved answers the AI can use word-for-word. Great for the questions you get all the time."
      >
        <div className="space-y-3">
          {content.faqs.map((f, i) => (
            <div key={i} className="rounded-xl border p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-muted-foreground text-xs font-medium">
                  FAQ {i + 1}
                </span>
                <button
                  onClick={() =>
                    set(
                      "faqs",
                      content.faqs.filter((_, idx) => idx !== i)
                    )
                  }
                  className="text-muted-foreground hover:text-red-500"
                  aria-label="Remove FAQ"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
              <input
                className={`${input} mb-2`}
                value={f.q}
                onChange={(e) => setFaq(i, "q", e.target.value)}
                placeholder="Question — e.g. Do you charge for a home valuation?"
              />
              <div className="mb-1 flex justify-end">
                {itemAssistButton(`faq-q-${i}`, () =>
                  assistItem("faqQuestion", "Question", f.q, (v) => setFaq(i, "q", v), `faq-q-${i}`)
                )}
              </div>
              <textarea
                rows={2}
                className={input}
                value={f.a}
                onChange={(e) => setFaq(i, "a", e.target.value)}
                placeholder="Approved answer — e.g. No, my home valuations are always free and no-obligation."
              />
              <div className="mt-1 flex justify-end">
                {itemAssistButton(`faq-a-${i}`, () =>
                  assistItem("faqAnswer", "Approved answer", f.a, (v) => setFaq(i, "a", v), `faq-a-${i}`)
                )}
              </div>
            </div>
          ))}
          {content.faqs.length < 30 ? (
            <button
              onClick={() => set("faqs", [...content.faqs, { q: "", a: "" }])}
              className="flex items-center gap-1 text-xs font-medium text-[#1b3d7a] hover:underline"
            >
              <Plus className="h-3.5 w-3.5" /> Add an FAQ
            </button>
          ) : null}
        </div>
      </Section>

      {/* AI setup — confirm-and-go */}
      <Section
        title="AI setup — done for you"
        desc="No prompt-writing. Generate a ready-to-use AI persona straight from everything above."
      >
        <div className="flex items-start gap-3 rounded-xl border border-blue-200/60 bg-blue-50/60 p-4 dark:border-blue-900/40 dark:bg-blue-950/30">
          <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-blue-500" />
          <div className="min-w-0 flex-1">
            <p className="text-sm text-blue-900/80 dark:text-blue-100/80">
              We&apos;ll write your AI assistant&apos;s voice from your profile
              and apply it to every channel — chat, SMS, and voice. You can fine
              tune it later on the AI Agents page.
            </p>
            <div className="mt-3 space-y-1 text-xs" data-testid="persona-disclosure">
              <p><span className="font-medium">Built from:</span> {personaSources.join(", ") || "nothing yet"}</p>
              <p className={personaGaps.length ? "text-amber-800 dark:text-amber-300" : "text-muted-foreground"}>
                <span className="font-medium">Missing or starter text:</span> {personaGaps.join(", ") || "none"}
              </p>
            </div>
            {personaGaps.length > 0 && (
              <p className="mt-3 text-xs text-amber-800 dark:text-amber-300">
                Still missing from this draft: {personaGaps.join(", ")}. Generating saves this draft first, and you&apos;ll be asked to confirm.
              </p>
            )}
            <Button
              className="mt-2"
              size="sm"
              onClick={generatePersona}
              disabled={generating || saving}
            >
              {generating ? (
                <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="mr-1 h-3.5 w-3.5" />
              )}
              Generate my AI assistant
            </Button>
          </div>
        </div>
      </Section>

      {/* Sticky save bar */}
      <div className="bg-background/95 fixed inset-x-0 bottom-0 z-10 border-t px-4 py-3 backdrop-blur lg:left-64">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mx-auto max-w-4xl">
          <p className="text-muted-foreground flex items-center gap-1.5 text-xs">
            <Shield className="h-3.5 w-3.5" />
            Saved to your private workspace. Used only by your AI tools.
          </p>
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              onClick={resetBlueprint}
              disabled={saving || resetting}
              className="text-muted-foreground hover:text-destructive"
            >
              {resetting ? (
                <Loader2 className="mr-1 h-4 w-4 animate-spin" />
              ) : (
                <Trash2 className="mr-1 h-4 w-4" />
              )}
              Start over
            </Button>
            <Button
              variant="outline"
              onClick={save}
              disabled={saving || loadFailed}
            >
              {saving ? (
                <Loader2 className="mr-1 h-4 w-4 animate-spin" />
              ) : (
                <Check className="mr-1 h-4 w-4" />
              )}
              Save profile
            </Button>
            {fromWizard && (
              <Button
                onClick={async () => {
                  const ok = await save();
                  if (ok) router.push(saPath("/get-started"));
                }}
                disabled={saving || loadFailed}
              >
                {saving ? (
                  <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                ) : (
                  <ArrowRight className="mr-1 h-4 w-4" />
                )}
                Save &amp; Continue setup
              </Button>
            )}
          </div>
        </div>
      </div>

      <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
        <DialogContent className="max-h-[80vh] max-w-xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>What AgentStack knows about your business</DialogTitle>
            <DialogDescription>
              This is your saved Blueprint, which AI assistants use when replying.
              Review edits below and click Save profile to update it.
            </DialogDescription>
          </DialogHeader>
          {(() => {
            const compiled = compileBusinessProfilePrompt(savedContent);
            return compiled ? (
              <pre className="bg-muted/30 rounded-lg border p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap">
                {compiled}
              </pre>
            ) : (
              <p className="text-muted-foreground rounded-lg border border-dashed p-6 text-center text-sm">
                No approved Blueprint details are saved yet. Review the draft
                below and click Save profile to make them available to AI tools.
              </p>
            );
          })()}
        </DialogContent>
      </Dialog>
      <Dialog
        open={mediaOpen !== null}
        onOpenChange={(open) => {
          if (!open) setMediaOpen(null);
        }}
      >
        <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {mediaOpen === "headshotUrl" || mediaOpen === "logoUrl"
                ? "Upload a profile image"
                : "Choose from your Media Library"}
            </DialogTitle>
            <DialogDescription>
              {mediaOpen === "headshotUrl" || mediaOpen === "logoUrl"
                ? "Upload a new image or select an approved image you already use. PDFs cannot be used for profile images."
                : "Upload a new approved asset or select one you already use. The selected file will be linked to this Blueprint field."}
            </DialogDescription>
          </DialogHeader>
          <MediaLibrary
            compact
            onSelect={(asset) => {
              if (mediaOpen) chooseMedia(mediaOpen, asset);
            }}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ToggleRow({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className="flex w-full items-start gap-3 rounded-lg border p-3 text-left"
    >
      <span
        className={`mt-0.5 flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors ${
          checked ? "bg-[#1b3d7a]" : "bg-muted"
        }`}
      >
        <span
          className={`h-4 w-4 rounded-full bg-white shadow transition-transform ${
            checked ? "translate-x-4" : ""
          }`}
        />
      </span>
      <span>
        <span className="block text-sm font-medium">{label}</span>
        <span className="text-muted-foreground block text-xs">{hint}</span>
      </span>
    </button>
  );
}
