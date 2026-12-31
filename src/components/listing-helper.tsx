"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { formatDollars } from "@/components/ui/price";
import { MAX_LINE, type DraftKind, type PriceRange } from "@/lib/listing-draft-rules";
import { photoForDraft } from "@/lib/photo-for-draft";

/** What a draft fills in. The form hands in what it holds now, so Undo can put it back. */
export interface DraftFields {
  title: string;
  description: string;
  category: string;
  priceRange: PriceRange | null;
}

interface ListingHelperProps {
  kind: DraftKind;
  /** The shop listing type the member picked, so the draft fits it. */
  listingType?: string;
  /** The member's first photo, if they added one. Sent only when they tick the box. */
  photo?: File;
  fields: DraftFields;
  onFill: (fields: DraftFields) => void;
  /** Told while a draft is being written, so the form can hold its Continue button. */
  onBusyChange?: (busy: boolean) => void;
}

const COPY: Record<DraftKind, { intro: string; label: string; placeholder: string; button: string; filled: string }> = {
  shop: {
    intro: "Describe your item in one line and get a draft title, description, category and price range to start from.",
    label: "Your item in one line",
    placeholder: "e.g. Hand-poured soy candles, lavender, 8 oz jars",
    button: "Draft my listing",
    filled: "Your title, description and category are filled in below.",
  },
  gig: {
    intro: "Say what you need in one line and get a draft title, description, category and budget range to start from.",
    label: "Your gig in one line",
    placeholder: "e.g. Need my lawn mowed and edged this weekend",
    button: "Draft my gig",
    filled: "Your title, description and category are filled in. Continue to read and edit them.",
  },
};

const UNAVAILABLE = "Drafts aren't available right now. You can still fill this in yourself.";
const PHOTO_UNREADABLE = "We couldn't use that photo. Untick the photo box and try again.";

/** Why no draft came back. */
type Problem =
  | { state: "error"; message: string; upgrade?: boolean }
  | { state: "blocked"; reason: string }
  | { state: "needs_more"; question: string; counted: boolean };

/** A draft, before it is fitted to what the form holds. */
interface Drafted {
  state: "drafted";
  title: string;
  description: string;
  /** "" when the draft's category isn't one of ours. */
  category: string;
  priceRange: PriceRange | null;
  left: string | null;
  warnings: string[];
}

/** The last draft filled in, kept so Undo can put back what the form held before it. */
interface Filled {
  previous: DraftFields;
  left: string | null;
  warnings: string[];
  pickCategory: boolean;
}

const isRange = (value: unknown): value is PriceRange =>
  typeof value === "object" && value !== null
  && typeof (value as PriceRange).low === "number" && typeof (value as PriceRange).high === "number";

/** "2 of 3 drafts left today", or null on a plan with no daily limit. */
function draftsLeft(usage: unknown): string | null {
  const { remaining, limit } = (usage ?? {}) as { remaining?: unknown; limit?: unknown };
  return typeof remaining === "number" && typeof limit === "number" ? `${remaining} of ${limit} drafts left today.` : null;
}

/** Reads the server's answer into what the member is shown. */
function readAnswer(ok: boolean, data: Record<string, unknown>): Problem | Drafted {
  if (!ok) {
    const message = typeof data.error === "string" ? data.error : UNAVAILABLE;
    return { state: "error", message, upgrade: data.upgrade === true };
  }
  if (data.blocked) return { state: "blocked", reason: typeof data.reason === "string" ? data.reason : "That isn't allowed on NexGigs." };
  if (typeof data.needsMore === "string") return { state: "needs_more", question: data.needsMore, counted: data.counted === true };

  const sent = (data.draft ?? {}) as Record<string, unknown>;
  if (typeof sent.title !== "string" || typeof sent.description !== "string") return { state: "error", message: UNAVAILABLE };
  return {
    state: "drafted",
    title: sent.title,
    description: sent.description,
    category: typeof sent.category === "string" ? sent.category : "",
    priceRange: isRange(sent.priceRange) ? sent.priceRange : null,
    left: draftsLeft(data.usage),
    warnings: Array.isArray(data.warnings) ? data.warnings.filter((warning): warning is string => typeof warning === "string") : [],
  };
}

/**
 * The listing helper: one line in, a draft title, description, category and
 * price range out, filled into the form for the member to edit. It only drafts.
 * Posting stays the member's own tap on the form's own button.
 */
export function ListingHelper({ kind, listingType, photo, fields, onFill, onBusyChange }: ListingHelperProps) {
  const [line, setLine] = useState("");
  const [usePhoto, setUsePhoto] = useState(false);
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [filled, setFilled] = useState<Filled | null>(null);
  const copy = COPY[kind];
  const withPhoto = kind === "shop" && usePhoto && photo !== undefined;
  const canDraft = !loading && (line.trim() !== "" || withPhoto);

  // A draft takes a few seconds. When it lands it is fitted to the form as it
  // is then, not as it was at the tap, and never after the member left the step.
  const latest = useRef(fields);
  latest.current = fields;
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  // The tick is for the photo it was given for: a different first photo needs its own.
  useEffect(() => setUsePhoto(false), [photo]);

  function setBusy(busy: boolean) {
    setLoading(busy);
    onBusyChange?.(busy);
  }

  async function requestDraft(): Promise<Problem | Drafted> {
    const sentPhoto = withPhoto && photo ? await photoForDraft(photo) : null;
    if (withPhoto && !sentPhoto) return { state: "error", message: PHOTO_UNREADABLE };
    const response = await fetch("/api/ai/suggest", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "listing_draft", draftFor: kind, content: line, listingType: listingType ?? "", photo: sentPhoto }),
    });
    return readAnswer(response.ok, await response.json());
  }

  function fill(draft: Drafted) {
    const previous = latest.current;
    // A draft with no category of ours leaves the member's own pick alone.
    const category = draft.category || previous.category;
    onFill({ title: draft.title, description: draft.description, category, priceRange: draft.priceRange });
    setFilled({ previous, left: draft.left, warnings: draft.warnings, pickCategory: !category });
  }

  async function handleDraft() {
    if (!canDraft) return;
    setBusy(true);
    setProblem(null);
    let result: Problem | Drafted;
    try {
      result = await requestDraft();
    } catch {
      result = { state: "error", message: UNAVAILABLE };
    }
    if (!mounted.current) return;
    if (result.state === "drafted") fill(result);
    else setProblem(result);
    setBusy(false);
  }

  function handleUndo(previous: DraftFields) {
    onFill(previous);
    setFilled(null);
  }

  return (
    <section aria-label="NexGigs Assistant" className="space-y-3 rounded-card border border-line bg-card p-4 shadow-card">
      <div>
        <p className="eyebrow">NexGigs Assistant</p>
        <p className="mt-1 text-sm leading-6 text-fg-muted">{copy.intro}</p>
      </div>

      <Input
        label={copy.label}
        value={line}
        maxLength={MAX_LINE}
        placeholder={copy.placeholder}
        enterKeyHint="go"
        onChange={(event) => setLine(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          void handleDraft();
        }}
      />

      {kind === "shop" && photo && (
        <label className="flex items-start gap-3 text-sm leading-6 text-fg-muted">
          <input
            type="checkbox"
            className="mt-1 h-4 w-4 shrink-0 accent-accent"
            checked={usePhoto}
            onChange={(event) => setUsePhoto(event.target.checked)}
          />
          <span>
            <span className="font-medium text-foreground">Use my first photo too.</span>{" "}
            It is sent to our AI service so the draft can describe what it shows.
          </span>
        </label>
      )}

      <Button type="button" variant="outline" className="w-full" loading={loading} disabled={!canDraft} onClick={handleDraft}>
        {!loading && <Sparkles aria-hidden="true" className="h-4 w-4" />}
        {loading ? "Writing your draft" : copy.button}
      </Button>

      {problem?.state === "error" && (
        <Notice
          tone={problem.upgrade ? "warning" : "danger"}
          action={problem.upgrade ? <a href="/settings?tab=billing" className="text-sm font-medium text-foreground underline">See plans</a> : undefined}
        >
          {problem.message}
        </Notice>
      )}
      {problem?.state === "blocked" && <Notice tone="danger" title="We can't draft that">{problem.reason}</Notice>}
      {problem?.state === "needs_more" && (
        <Notice tone="info" title="One more detail">
          {problem.question}
          {!problem.counted && " This didn't use one of today's drafts."}
        </Notice>
      )}
      {filled && !loading && (
        <Notice
          tone="success"
          title="Draft ready"
          action={<Button type="button" variant="ghost" size="sm" onClick={() => handleUndo(filled.previous)}>Undo</Button>}
        >
          {copy.filled} Check every word and change anything that&apos;s off.
          {filled.pickCategory && " Pick the category yourself: the draft didn't match one of ours."}
          {filled.left && ` ${filled.left}`}
        </Notice>
      )}
      {filled && !loading && filled.warnings.length > 0 && (
        <Notice tone="warning" title="Before you post">
          <ul className="list-disc space-y-1 pl-4">
            {filled.warnings.map((warning) => <li key={warning}>{warning}</li>)}
          </ul>
        </Notice>
      )}

      <p className="text-xs leading-5 text-fg-subtle">
        Written by AI from what you give it here. Nothing is posted until you post it.
      </p>
    </section>
  );
}

/** The draft's price range, wherever a form shows it. Always labelled as a suggestion. */
export function SuggestedPriceRange({ range, action }: { range: PriceRange; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-line bg-card p-4">
      <div className="min-w-0">
        <p className="eyebrow">Suggested range</p>
        <p className="mt-1 text-lg font-semibold tabular-nums text-foreground">
          {formatDollars(range.low)} – {formatDollars(range.high)}
        </p>
        <p className="mt-1 text-xs leading-5 text-fg-muted">
          A suggestion only, written by AI. It is not based on sales on NexGigs, so set the price that works for you.
        </p>
      </div>
      {action}
    </div>
  );
}
