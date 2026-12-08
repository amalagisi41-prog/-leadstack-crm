"use client";

import {
  useCallback,
  useMemo,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  ArrowUpRight,
  Bot,
  Check,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  ImageIcon,
  Loader2,
  Paperclip,
  Send,
  ShieldCheck,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { cn } from "@/lib/utils";
import type { ZackAction } from "@/lib/assistant/actions";
import { cleanAssistantAnswer } from "@/lib/assistant/response";
import type { ZackLink } from "@/lib/assistant/zack-screens";
import { ZackMarkdown } from "@/components/assistant/zack-markdown";
import { redactApiKeys } from "@/lib/direct-mail/setup-guide";

interface WebSource {
  n: number;
  url: string;
  title: string;
  tier: string;
  publishedAt: string | null;
  stale: boolean;
}

/**
 * "Ask Zack" — the operator's AI assistant, available on every
 * dashboard page as a right-hand slide-over. Opened from the header pill or
 * the sidebar entry via a window event so no prop-drilling is needed.
 *
 * On Studio surfaces (Website Studio, Social Planner, Funnels, Broadcasts,
 * Templates) the assistant switches to a marketing + design persona and
 * shows matching suggestion chips.
 */

const OPEN_EVENT = "agentstack:ask-assistant";
const ASSISTANT_NAME = "Zack";

interface OpenAskAssistantOptions {
  /**
   * Pre-seeded question fired immediately on open — used by contextual
   * triggers elsewhere in the app (e.g. "Summarize this conversation" on a
   * Conversation thread, "Suggest next action" on a Contact profile) so the
   * operator gets an answer in one click instead of composing the prompt
   * themselves.
   */
  prompt?: string;
}

export function openAskAssistant(options?: OpenAskAssistantOptions) {
  window.dispatchEvent(
    new CustomEvent<OpenAskAssistantOptions>(OPEN_EVENT, {
      detail: options ?? {},
    })
  );
}

const STUDIO_PATHS = [
  "/website-studio",
  "/social",
  "/funnels",
  "/broadcasts",
  "/templates",
  "/website",
];

const CRM_SUGGESTIONS = [
  "Write a follow-up email for a buyer who went quiet",
  "What should I focus on today?",
  "Help me prepare for a listing appointment",
  "Draft a market update for my sphere",
];

const STUDIO_SUGGESTIONS = [
  "Write a listing description for a 3BR colonial",
  "Draft 5 Instagram captions for a new listing",
  "Write copy for a home-valuation landing page",
  "What should my open house email say?",
];

interface Msg {
  role: "user" | "assistant";
  content: string;
  action?: ZackAction | null;
  links?: ZackLink[];
  sources?: WebSource[];
}

interface MediaAttachment {
  id?: string;
  name: string;
  url: string;
}

export function AskAssistantPanel() {
  const pathname = usePathname();
  const router = useRouter();
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  // Collapsed keeps the conversation but shrinks Zack to a bar, so the
  // operator can follow steps on the screen Zack is describing.
  const [collapsed, setCollapsed] = useState(false);
  // Prompt 72 §3: one conversation per workspace — opening Zack in a
  // workspace shows only that workspace's thread.
  const [threads, setThreads] = useState<Record<string, Msg[]>>({});
  const threadKeyFromPath = pathname?.match(/^\/sa\/([^/]+)/)?.[1] ?? "_agency";
  const messages = useMemo(() => threads[threadKeyFromPath] ?? [], [threads, threadKeyFromPath]);
  const setMessages = useCallback(
    (update: Msg[] | ((prev: Msg[]) => Msg[])) =>
      setThreads((all) => {
        const prev = all[threadKeyFromPath] ?? [];
        return { ...all, [threadKeyFromPath]: typeof update === "function" ? update(prev) : update };
      }),
    [threadKeyFromPath],
  );
  const [input, setInput] = useState("");
  const [thinking, setThinking] = useState(false);
  const [screenContextAllowed, setScreenContextAllowed] = useState(false);
  const [attachment, setAttachment] = useState<MediaAttachment | null>(null);
  const [uploadingAttachment, setUploadingAttachment] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [actionState, setActionState] = useState<
    Record<number, "running" | "done" | "error">
  >({});
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const attachmentInputRef = useRef<HTMLInputElement>(null);

  const firstName = (user?.displayName ?? "").split(" ")[0] || "";
  const subAccountId = pathname?.match(/^\/sa\/([^/]+)/)?.[1] ?? null;
  const isStudio = STUDIO_PATHS.some((p) => pathname?.includes(p));

  // Why the upload buttons are greyed out, shown beside them instead of a
  // silent disabled state.
  const uploadDisabledReason = !subAccountId
    ? "Open a workspace to upload media. Uploads go to that workspace's Media Library."
    : uploadingAttachment
      ? "Uploading…"
      : thinking
        ? "Available once Zack finishes replying."
        : null;
  const suggestions = isStudio ? STUDIO_SUGGESTIONS : CRM_SUGGESTIONS;

  const readVisibleScreen = useCallback((): string | undefined => {
    if (!screenContextAllowed) return undefined;
    const main = document.querySelector("main");
    const visibleText = (main?.textContent ?? document.body.textContent ?? "")
      .replace(/\s+/g, " ")
      .trim();
    return visibleText ? visibleText.slice(0, 12000) : undefined;
  }, [screenContextAllowed]);

  useEffect(() => {
    function onOpen(e: Event) {
      const prompt = (e as CustomEvent<OpenAskAssistantOptions>).detail?.prompt;
      setOpen(true);
      setCollapsed(false);
      if (prompt && prompt.trim()) {
        askRef.current(prompt);
      } else {
        setTimeout(() => inputRef.current?.focus(), 50);
      }
    }
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_EVENT, onOpen);
  }, []);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [messages, thinking]);

  // Always-current ref so the open-event listener (attached once on mount)
  // can fire the latest `ask` without a stale closure over `messages`.
  const askRef = useRef<(q: string) => void>(() => {});

  const ask = useCallback(
    async (
      question: string,
      attachedFile: MediaAttachment | null = attachment
    ) => {
      // A pasted API key never leaves the browser or stays on screen.
      const q = redactApiKeys(question.trim());
      if ((!q && !attachedFile) || thinking) return;
      const prompt = [
        q || "Please use the uploaded file for the current task.",
        attachedFile
          ? `[Approved Media Library attachment: ${attachedFile.name} — ${attachedFile.url}]`
          : "",
      ]
        .filter(Boolean)
        .join("\n\n");
      setInput("");
      setAttachment(null);
      setUploadError(null);
      setMessages((m) => [
        ...m,
        {
          role: "user",
          content: `${q || "Use this uploaded file."}${attachedFile ? `\n\nAttached: ${attachedFile.name}` : ""}`,
        },
      ]);
      setThinking(true);
      try {
        const res = await fetch("/api/assistant", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            question: prompt,
            history: messages.slice(-10),
            subAccountId,
            mode: isStudio ? "studio" : "crm",
            firstName,
            currentPath: `${pathname}${window.location.search}`,
            screenContext: readVisibleScreen(),
          }),
        });
        const data = (await res.json()) as {
          answer?: string;
          error?: string;
          action?: ZackAction | null;
          links?: ZackLink[];
          sources?: WebSource[];
        };
        setMessages((m) => [
          ...m,
          {
            role: "assistant",
            content:
              res.ok && data.answer
                ? cleanAssistantAnswer(data.answer)
                : (data.error ?? "Something went wrong — try again."),
            action: res.ok ? data.action : null,
            links: res.ok ? data.links ?? [] : [],
            sources: res.ok ? data.sources ?? [] : [],
          },
        ]);
      } catch {
        setMessages((m) => [
          ...m,
          {
            role: "assistant",
            content:
              "I couldn't reach the server. Check your connection and try again.",
          },
        ]);
      } finally {
        setThinking(false);
      }
    },
    [
      attachment,
      messages,
      thinking,
      subAccountId,
      isStudio,
      firstName,
      pathname,
      readVisibleScreen,
      setMessages,
    ]
  );

  useEffect(() => {
    askRef.current = (q: string) => void ask(q);
  }, [ask]);

  async function handleAttachmentChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !subAccountId) return;
    setUploadError(null);
    setUploadingAttachment(true);
    try {
      const body = new FormData();
      body.append("file", file);
      const res = await fetch(`/api/sub-accounts/${subAccountId}/media`, {
        method: "POST",
        body,
      });
      const data = (await res.json().catch(() => ({}))) as {
        asset?: { id?: string; name?: string; url?: string };
        error?: string;
      };
      if (!res.ok || !data.asset?.url) {
        throw new Error(data.error ?? "Upload failed.");
      }
      setAttachment({
        id: data.asset.id,
        name: data.asset.name ?? file.name,
        url: data.asset.url,
      });
    } catch (error) {
      setUploadError(
        error instanceof Error
          ? error.message
          : "Upload failed. Please try again."
      );
    } finally {
      setUploadingAttachment(false);
    }
  }

  async function approveAction(action: ZackAction, messageIndex: number) {
    if (!subAccountId && action.type !== "navigate") {
      setActionState((state) => ({ ...state, [messageIndex]: "error" }));
      return;
    }
    setActionState((state) => ({ ...state, [messageIndex]: "running" }));
    try {
      if (action.type === "navigate") {
        router.push(action.path);
        setOpen(false);
      } else if (action.type === "populate_form_from_blueprint") {
        window.dispatchEvent(
          new CustomEvent("agentstack:populate-form-from-blueprint", {
            detail: { formId: action.formId },
          })
        );
      } else if (action.type === "populate_booking_from_blueprint") {
        window.dispatchEvent(
          new CustomEvent("agentstack:populate-booking-from-blueprint", {
            detail: { bookingId: action.bookingId },
          })
        );
      } else if (action.type === "remember" || action.type === "forget") {
        const response =
          action.type === "remember"
            ? await fetch(`/api/sub-accounts/${subAccountId}/zack-memory`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  confirmed: true,
                  via: "chat",
                  category: action.category,
                  fact: action.fact,
                  replacesId: action.replacesId,
                }),
              })
            : await fetch(`/api/sub-accounts/${subAccountId}/zack-memory/${action.entryId}`, {
                method: "DELETE",
              });
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        if (!response.ok) throw new Error(data.error ?? "The memory could not be updated.");
        setActionState((state) => ({ ...state, [messageIndex]: "done" }));
        setMessages((items) => [
          ...items,
          {
            role: "assistant",
            content:
              action.type === "remember"
                ? action.replacesFact
                  ? `Updated. I replaced "${action.replacesFact}" with "${action.fact}". The old version is kept in the entry's history.`
                  : `Saved to my memory: "${action.fact}".`
                : `Forgotten. I removed "${action.fact}" from my memory.`,
          },
        ]);
        return;
      } else {
        let endpoint = "";
        let method = "POST";
        let body: Record<string, unknown> = {};
        if (action.type === "set_daily_briefing") {
          endpoint = `/api/sub-accounts/${subAccountId}/daily-briefing`;
          body = { enabled: action.enabled };
        } else if (action.type === "set_ai_channel") {
          endpoint = `/api/sub-accounts/${subAccountId}/ai-agent/channels/${action.channel}`;
          method = "PATCH";
          body = { enabled: action.enabled };
        } else if (action.type === "set_feature_gate") {
          endpoint = `/api/agency/sub-accounts/${subAccountId}/feature-gates`;
          method = "PATCH";
          body = { [action.feature]: action.enabled };
        }
        const response = await fetch(endpoint, {
          method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        const data = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        if (!response.ok)
          throw new Error(data.error ?? "The change could not be applied.");
      }
      setActionState((state) => ({ ...state, [messageIndex]: "done" }));
      setMessages((items) => [
        ...items,
        { role: "assistant", content: `${action.label} is complete.` },
      ]);
    } catch (error) {
      setActionState((state) => ({ ...state, [messageIndex]: "error" }));
      setMessages((items) => [
        ...items,
        {
          role: "assistant",
          content:
            error instanceof Error
              ? `I couldn't make that change: ${error.message}`
              : "I couldn't make that change. Please try again.",
        },
      ]);
    }
  }

  if (!open) return null;

  return (
    <>
      {collapsed ? null : (
        <button
          aria-label="Close assistant"
          onClick={() => setOpen(false)}
          className="fixed inset-0 z-40 bg-black/20 md:hidden"
        />
      )}
      <aside
        className={cn(
          "bg-card fixed right-0 left-0 z-50 flex w-full flex-col shadow-2xl sm:left-auto sm:max-w-[400px] sm:border-l",
          collapsed ? "bottom-0 h-auto rounded-tl-xl border-t" : "inset-y-0"
        )}
        role="dialog"
        aria-label={`Ask ${ASSISTANT_NAME}`}
      >
        {/* header */}
        <div className="bg-primary text-primary-foreground flex shrink-0 items-center justify-between gap-3 px-4 py-3.5">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-rose-600">
              <Bot className="h-5 w-5 text-white" />
            </span>
            <div>
              <p className="leading-tight font-semibold">{ASSISTANT_NAME}</p>
              <p className="text-primary-foreground/60 text-xs">
                Ask me anything
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1">
          <button
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? "Expand Zack" : "Minimize Zack"}
            aria-expanded={!collapsed}
            title={collapsed ? "Expand" : "Minimize — keep Zack open beside the screen"}
            className="text-primary-foreground/70 hover:text-primary-foreground rounded-md p-1.5 transition-colors hover:bg-white/10"
          >
            {collapsed ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>
          <button
            onClick={() => setOpen(false)}
            aria-label="Close"
            className="text-primary-foreground/70 hover:text-primary-foreground rounded-md p-1.5 transition-colors hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
          </div>
        </div>

        {collapsed ? null : (<>
        <div className="bg-muted/30 shrink-0 border-b px-3 py-2">
          <button
            type="button"
            aria-pressed={screenContextAllowed}
            onClick={() => setScreenContextAllowed((allowed) => !allowed)}
            className={cn(
              "flex min-h-9 w-full items-center justify-between gap-3 rounded-lg border px-3 text-left text-xs transition-colors",
              screenContextAllowed
                ? "border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-100"
                : "bg-background text-muted-foreground hover:bg-muted"
            )}
          >
            <span className="flex items-center gap-2 font-medium">
              {screenContextAllowed ? (
                <Eye className="h-3.5 w-3.5" />
              ) : (
                <EyeOff className="h-3.5 w-3.5" />
              )}
              {screenContextAllowed
                ? "Zack can use this screen"
                : "Allow Zack to use this screen"}
            </span>
            <span>{screenContextAllowed ? "On" : "Off"}</span>
          </button>
          <p className="text-muted-foreground mt-1 px-1 text-[11px] leading-4">
            Off by default. When on, Zack reads the text visible on this page
            (not other tabs, files or passwords) so it can answer about what
            you&apos;re looking at. Applies to this chat only.
          </p>
        </div>

        {/* thread */}
        <div ref={scrollRef} className="flex-1 space-y-4 overflow-y-auto p-4">
          <AssistantBubble>
            Hi{firstName ? ` ${firstName}` : ""}! I&apos;m Zack, your AgentStack
            assistant.
            {isStudio
              ? " I'm also your marketing and design assistant here in the Studio — ask me for listing copy, captions, campaign ideas, or design advice."
              : " I know your business and your goals. Ask me anything — I can write emails, prep you for appointments, or tell you what to do next."}
          </AssistantBubble>

          {messages.map((m, i) =>
            m.role === "assistant" ? (
              <div key={i} className="space-y-2">
                <AssistantBubble>
                  <ZackMarkdown text={m.content} />
                </AssistantBubble>
                {m.sources?.length ? (
                  <ol className="ml-9 space-y-1 text-xs text-muted-foreground" aria-label="Web sources">
                    {m.sources.map((s) => (
                      <li key={s.url} className="break-words">
                        [{s.n}]{" "}
                        <a href={s.url} target="_blank" rel="noopener noreferrer nofollow" className="underline">
                          {s.title || new URL(s.url).hostname}
                        </a>
                        {s.publishedAt ? ` · ${s.publishedAt.slice(0, 10)}` : " · date unknown"}
                        {s.stale ? " · older than 90 days" : ""}
                      </li>
                    ))}
                  </ol>
                ) : null}
                {m.links?.length ? (
                  <div className="ml-9 flex flex-wrap gap-2">
                    {m.links.map((l) => (
                      <button
                        key={l.href}
                        type="button"
                        onClick={() => {
                          router.push(l.href);
                          setCollapsed(true);
                        }}
                        className="inline-flex items-center gap-1 rounded-full border border-[#173B7A]/30 bg-[#173B7A]/5 px-3 py-1.5 text-xs font-medium text-[#173B7A] hover:bg-[#173B7A]/10 dark:text-blue-200"
                      >
                        {l.label}
                        <ArrowUpRight className="h-3 w-3" />
                      </button>
                    ))}
                  </div>
                ) : null}
                {m.action ? (
                  <PermissionCard
                    action={m.action}
                    state={actionState[i]}
                    onApprove={() => void approveAction(m.action!, i)}
                    onDecline={() =>
                      setMessages((items) =>
                        items.map((item, index) =>
                          index === i ? { ...item, action: null } : item
                        )
                      )
                    }
                  />
                ) : null}
              </div>
            ) : (
              <div key={i} className="flex justify-end">
                <div className="bg-foreground text-background max-w-[85%] rounded-2xl rounded-br-sm px-3.5 py-2.5 text-sm whitespace-pre-wrap">
                  {m.content}
                </div>
              </div>
            )
          )}

          {thinking && (
            <AssistantBubble>
              <span className="inline-flex gap-1">
                <Dot delay="0ms" />
                <Dot delay="150ms" />
                <Dot delay="300ms" />
              </span>
            </AssistantBubble>
          )}

          {messages.length === 0 && !thinking && (
            <div className="flex flex-col gap-2 pt-2">
              {suggestions.map((s) => (
                <button
                  key={s}
                  onClick={() => void ask(s)}
                  className="bg-background hover:bg-muted flex items-center gap-2 rounded-full border px-3.5 py-2 text-left text-xs transition-colors"
                >
                  <Sparkles className="h-3.5 w-3.5 shrink-0 text-rose-500" />
                  {s}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* composer */}
        <div className="shrink-0 border-t p-3">
          {attachment ? (
            <div className="bg-muted mb-2 flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs">
              <span className="truncate">Attached: {attachment.name}</span>
              <button
                type="button"
                className="text-muted-foreground hover:text-foreground shrink-0"
                onClick={() => setAttachment(null)}
              >
                Remove
              </button>
            </div>
          ) : null}
          {uploadError ? (
            <p className="mb-2 text-xs text-red-600">{uploadError}</p>
          ) : null}
            <input
              ref={attachmentInputRef}
              hidden
              type="file"
              accept="image/*,.pdf"
              onChange={(event) => void handleAttachmentChange(event)}
            />
            <div className="mb-2 flex flex-wrap gap-2">
              <button
                type="button"
                className="bg-muted/60 hover:bg-muted flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs transition-colors"
                onClick={() =>
                  subAccountId && router.push(`/sa/${subAccountId}/media`)
                }
              >
                <ImageIcon className="h-3.5 w-3.5" />
                Open Media Library
              </button>
              <button
                type="button"
                className="bg-muted/60 hover:bg-muted flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs transition-colors disabled:opacity-40"
                onClick={() => attachmentInputRef.current?.click()}
                disabled={uploadDisabledReason !== null}
                title={uploadDisabledReason ?? undefined}
                aria-describedby="zack-upload-hint"
              >
                <Upload className="h-3.5 w-3.5" />
                Upload approved media
              </button>
            </div>
            <p id="zack-upload-hint" className="text-muted-foreground mb-2 text-[11px]">
              {uploadDisabledReason ??
                "Upload an image or PDF to the approved Media Library; Zack can use it in this task."}
            </p>
            <form
            className="flex items-end gap-2 p-0"
            onSubmit={(e) => {
              e.preventDefault();
              void ask(input);
            }}
          >
            <button
              type="button"
              aria-label="Upload file to Media Library"
              className="bg-muted/60 hover:bg-muted flex h-11 w-11 shrink-0 items-center justify-center rounded-full border transition-colors disabled:opacity-40"
              onClick={() => attachmentInputRef.current?.click()}
              disabled={uploadDisabledReason !== null}
              title={uploadDisabledReason ?? undefined}
            >
              {uploadingAttachment ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Paperclip className="h-4 w-4" />
              )}
            </button>
            <textarea
              ref={inputRef}
              rows={1}
              value={input}
              placeholder={`Ask ${ASSISTANT_NAME}…`}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void ask(input);
                }
              }}
              className="bg-muted/60 placeholder:text-muted-foreground/60 max-h-32 min-h-[44px] flex-1 resize-none rounded-full border px-4 py-2.5 text-sm outline-none focus:border-rose-500/50 focus:ring-1 focus:ring-rose-500/30"
            />
            <button
              type="submit"
              disabled={
                (!input.trim() && !attachment) ||
                thinking ||
                uploadingAttachment
              }
              aria-label="Send"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-rose-600 text-white transition-opacity hover:opacity-90 disabled:opacity-40"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </div>
        </>)}
      </aside>
    </>
  );
}

function PermissionCard({
  action,
  state,
  onApprove,
  onDecline,
}: {
  action: ZackAction;
  state?: "running" | "done" | "error";
  onApprove: () => void;
  onDecline: () => void;
}) {
  return (
    <div className="ml-9 rounded-xl border border-blue-200 bg-blue-50 p-3 text-[#173B7A] dark:border-blue-800 dark:bg-blue-950/30 dark:text-blue-100">
      <div className="flex items-start gap-2">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
        <div>
          <p className="text-sm font-semibold">Your permission is required</p>
          <p className="mt-1 text-xs leading-5">{action.description}</p>
        </div>
      </div>
      <div className="mt-3 flex gap-2">
        <button
          type="button"
          onClick={onApprove}
          disabled={state === "running" || state === "done"}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-[#173B7A] px-3 text-xs font-semibold text-white disabled:opacity-60"
        >
          {state === "running" ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : state === "done" ? (
            <Check className="h-3.5 w-3.5" />
          ) : null}
          {state === "done" ? "Completed" : action.label}
        </button>
        {state !== "done" ? (
          <button
            type="button"
            onClick={onDecline}
            disabled={state === "running"}
            className="min-h-9 rounded-lg border bg-white px-3 text-xs font-medium text-slate-700 disabled:opacity-60 dark:bg-slate-900 dark:text-slate-200"
          >
            Not now
          </button>
        ) : null}
      </div>
      {state === "error" ? (
        <p className="mt-2 text-xs text-red-600 dark:text-red-400">
          The change was not applied. Zack added the reason below.
        </p>
      ) : null}
    </div>
  );
}

function AssistantBubble({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex gap-2.5">
      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-rose-600">
        <Sparkles className="h-3.5 w-3.5 text-white" />
      </span>
      <div className="bg-background max-w-[85%] rounded-2xl rounded-tl-sm border px-3.5 py-2.5 text-sm leading-relaxed">
        {children}
      </div>
    </div>
  );
}

function Dot({ delay }: { delay: string }) {
  return (
    <span
      className="bg-muted-foreground/60 h-1.5 w-1.5 animate-bounce rounded-full"
      style={{ animationDelay: delay }}
    />
  );
}

/** Header pill that opens the assistant. */
export function AskAssistantButton({ className }: { className?: string }) {
  return (
    <button
      onClick={() => openAskAssistant()}
      className={cn(
        "bg-card hover:bg-muted flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-sm font-medium transition-colors",
        className
      )}
    >
      <Sparkles className="h-3.5 w-3.5 text-rose-500" />
      <span className="hidden sm:inline">Ask {ASSISTANT_NAME}</span>
    </button>
  );
}
