"use client";

import { useState } from "react";
import { Sparkles, Loader2, AlertTriangle, CheckCircle, X, Zap, ArrowUpRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface AIAssistProps {
  listingType?: "job" | "shop";
  title?: string;
  description?: string;
  category?: string;
  price?: number;
  onApplySuggestion?: (text: string) => void;
  className?: string;
}

/** What's left today, from the server. Null when the plan has no limit, so nothing is shown. */
function usageOf(data: { usage?: { remaining: number | null; limit: number | null } | null }, feature: string) {
  const { remaining, limit } = data.usage ?? {};
  return typeof remaining === "number" && typeof limit === "number" ? { remaining, limit, feature } : null;
}

const MAX_EARLIER = 3;
/** Keeps the newest answers, to send along so the next one is different. */
const remember = (answers: string[], answer: string) => [...answers, answer].slice(-MAX_EARLIER);

export function AIJobAssist({
  listingType = "job",
  title,
  description,
  category,
  price,
  onApplySuggestion,
  className,
}: AIAssistProps) {
  const [loading, setLoading] = useState(false);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [improvedDesc, setImprovedDesc] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [blocked, setBlocked] = useState(false);
  const [blockReason, setBlockReason] = useState("");
  const [show, setShow] = useState(false);
  const [rewriting, setRewriting] = useState(false);
  const [usageInfo, setUsageInfo] = useState<{ remaining: number; limit: number; feature: string } | null>(null);
  const [needsUpgrade, setNeedsUpgrade] = useState(false);
  const [earlier, setEarlier] = useState<{ tips: string[]; rewrites: string[] }>({ tips: [], rewrites: [] });

  async function handleGetSuggestions() {
    if (!title && !description) {
      setSuggestions(["Please enter a job title and description first."]);
      setShow(true);
      return;
    }
    setLoading(true);
    setNeedsUpgrade(false);
    setUsageInfo(null);
    setShow(false);
    setSuggestions([]);
    setImprovedDesc(null);
    setWarnings([]);
    setBlocked(false);

    try {
      const res = await fetch("/api/ai/suggest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "job_description",
          title: title || "",
          description: description || "",
          category: category || "",
          price: price || 0,
          previous: earlier.tips,
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        if (data.upgrade) {
          setNeedsUpgrade(true);
          setSuggestions([data.error]);
          setUsageInfo({ remaining: 0, limit: data.limit ?? 0, feature: "tips" });
        } else {
          setSuggestions([data.error || "AI tips aren't available right now. You can still post."]);
        }
        setShow(true);
        setLoading(false);
        return;
      }

      if (data.error) {
        setSuggestions([data.error]);
      } else if (data.blocked) {
        setBlocked(true);
        setBlockReason(data.reason || "Content not allowed");
      } else {
        const tips: string[] = data.suggestions ?? [];
        setSuggestions(tips);
        setEarlier((seen) => ({ ...seen, tips: remember(seen.tips, tips.join("\n")) }));
        setWarnings(data.warnings || []);
        setNeedsUpgrade(false);
        setUsageInfo(usageOf(data, "tips"));
      }
      setShow(true);
    } catch {
      setSuggestions(["AI assistant is temporarily unavailable. Your post will still be reviewed."]);
      setShow(true);
    }
    setLoading(false);
  }

  async function handleRewrite() {
    if (!title && !description) return;
    setRewriting(true);
    setSuggestions([]);
    setNeedsUpgrade(false);
    setUsageInfo(null);
    setShow(false);
    setImprovedDesc(null);
    setWarnings([]);
    setBlocked(false);
    try {
      const res = await fetch("/api/ai/suggest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "rewrite", listingType, title, description, category, price, previous: earlier.rewrites }),
      });
      const data = await res.json();
      if (!res.ok && data.upgrade) {
        setNeedsUpgrade(true);
        setSuggestions([data.error]);
        setUsageInfo({ remaining: 0, limit: data.limit ?? 0, feature: "rewrite" });
        setShow(true);
      } else if (data.blocked) {
        setBlocked(true);
        setBlockReason(data.reason || "Content not allowed");
        setShow(true);
      } else if (data.rewrittenDescription && onApplySuggestion) {
        setImprovedDesc(data.rewrittenDescription);
        setEarlier((seen) => ({ ...seen, rewrites: remember(seen.rewrites, data.rewrittenDescription) }));
        setNeedsUpgrade(false);
        setUsageInfo(usageOf(data, "rewrite"));
        setShow(true);
      } else if (data.error) {
        setSuggestions([data.error]);
        setShow(true);
      }
    } catch {
      setSuggestions(["Rewrite service unavailable. Try again later."]);
      setShow(true);
    }
    setRewriting(false);
  }

  return (
    <div className={cn("space-y-2", className)}>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={handleGetSuggestions}
          disabled={loading || rewriting || (!title && !description)}
          className="text-fg-muted hover:text-foreground"
        >
          {loading ? (
            <><Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> Analyzing...</>
          ) : (
            <><Sparkles className="w-3.5 h-3.5 mr-1" /> Get tips</>
          )}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={handleRewrite}
          disabled={loading || rewriting || (!title && !description)}
          className="text-fg-muted hover:text-foreground"
        >
          {rewriting ? (
            <><Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> Rewriting...</>
          ) : (
            <><Sparkles className="w-3.5 h-3.5 mr-1" /> Rewrite description</>
          )}
        </Button>
        {usageInfo && (
          <span className="flex items-center gap-1 text-xs text-fg-subtle ml-auto">
            <Zap className="w-3 h-3" />
            {usageInfo.remaining}/{usageInfo.limit} {usageInfo.feature} today
          </span>
        )}
      </div>

      {show && (
        <div className="rounded-xl border border-line-strong bg-surface-raised p-3 space-y-2 relative">
          <button
            type="button"
            onClick={() => setShow(false)}
            aria-label="Close AI help"
            className="absolute top-2 right-2 text-fg-subtle hover:text-foreground"
          >
            <X className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-1.5 text-xs font-medium text-fg-muted">
            <Sparkles className="w-3.5 h-3.5" /> AI Assistant
          </div>

          {blocked && (
            <div className="flex gap-2 p-2 rounded-lg bg-danger/10 border border-danger/40">
              <AlertTriangle className="w-4 h-4 text-danger flex-shrink-0 mt-0.5" />
              <div className="text-xs text-danger">{blockReason}</div>
            </div>
          )}

          {needsUpgrade && (
            <div className="flex flex-col gap-2 p-3 rounded-lg bg-surface-raised border border-line-strong">
              <div className="flex items-center gap-2">
                <Zap className="w-4 h-4 text-fg-muted flex-shrink-0" />
                <span className="text-xs font-medium text-fg-muted">Daily limit reached</span>
              </div>
              <p className="text-xs text-fg-muted">
                Upgrade your plan to unlock more AI-powered suggestions and rewrites.
              </p>
              <a
                href="/settings?tab=billing"
                className="inline-flex items-center gap-1 text-xs font-medium text-fg-muted hover:text-foreground transition-colors"
              >
                Upgrade plan <ArrowUpRight className="w-3 h-3" />
              </a>
            </div>
          )}

          {warnings.length > 0 && (
            <div className="flex gap-2 p-2 rounded-lg bg-warning/10 border border-warning/30">
              <AlertTriangle className="w-4 h-4 text-warning flex-shrink-0 mt-0.5" />
              <div className="text-xs text-warning space-y-0.5">
                {warnings.map((w, i) => (
                  <p key={i}>{w}</p>
                ))}
              </div>
            </div>
          )}

          {suggestions.length > 0 && (
            <div className="space-y-1.5">
              {suggestions.map((s, i) => (
                <div key={i} className="flex gap-2 text-xs text-fg-muted">
                  <CheckCircle className="w-3.5 h-3.5 text-success flex-shrink-0 mt-0.5" />
                  <span>{s}</span>
                </div>
              ))}
            </div>
          )}

          {improvedDesc && onApplySuggestion && (
            <div className="mt-2 pt-2 border-t border-line">
              <p className="text-xs text-fg-muted mb-1">Suggested description:</p>
              <p className="text-xs text-foreground bg-surface-raised rounded-lg p-2 leading-relaxed">
                {improvedDesc}
              </p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="mt-2 w-full text-xs"
                onClick={() => {
                  onApplySuggestion(improvedDesc);
                  setShow(false);
                }}
              >
                Apply Suggested Description
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Inline content checker — shows warnings in real-time as user types.
 */
interface ContentCheckerProps {
  content: string;
  className?: string;
}

export function ContentChecker({ content, className }: ContentCheckerProps) {
  const [warnings, setWarnings] = useState<string[]>([]);
  const [blocked, setBlocked] = useState(false);
  const [checked, setChecked] = useState("");

  // Only check when content changes significantly (debounced check)
  if (content.length > 10 && content !== checked && content.length % 20 === 0) {
    // Use the rule-based moderation (instant, no API call)
    import("@/lib/moderation").then(({ moderateContent }) => {
      const result = moderateContent(content);
      setWarnings(result.warnings);
      setBlocked(result.blocked);
      setChecked(content);
    });
  }

  if (warnings.length === 0 && !blocked) return null;

  return (
    <div className={cn("space-y-1", className)}>
      {blocked && (
        <div className="flex items-center gap-1.5 text-xs text-danger">
          <AlertTriangle className="w-3 h-3" />
          <span>This content contains prohibited language and cannot be posted.</span>
        </div>
      )}
      {warnings.map((w, i) => (
        <div key={i} className="flex items-center gap-1.5 text-xs text-warning">
          <AlertTriangle className="w-3 h-3" />
          <span>{w}</span>
        </div>
      ))}
    </div>
  );
}
