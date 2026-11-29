"use client";

import { Sparkles } from "lucide-react";
import { openAskAssistant } from "@/components/dashboard/ask-assistant-panel";

/** Points new users to Zack by name, with one click to open him. */
export function AskZackCallout({ prompt, text }: { prompt: string; text: string }) {
  return (
    <div className="bg-card flex flex-col gap-3 rounded-2xl border p-4 sm:flex-row sm:items-center sm:justify-between" data-testid="ask-zack-callout">
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-rose-600">
          <Sparkles className="h-4 w-4 text-white" />
        </span>
        <div>
          <p className="text-sm font-semibold">Stuck? Ask Zack</p>
          <p className="text-muted-foreground text-sm">{text}</p>
        </div>
      </div>
      <button
        type="button"
        onClick={() => openAskAssistant({ prompt })}
        className="inline-flex min-h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-rose-600 px-3.5 text-sm font-medium text-white hover:opacity-90"
      >
        <Sparkles className="h-3.5 w-3.5" />
        Ask Zack
      </button>
    </div>
  );
}
