"use client";

import { useEffect, useState } from "react";
import { Loader2, Zap } from "lucide-react";
import { BackButton } from "@/components/ui/back-button";
import { Notice } from "@/components/ui/notice";
import { LEVELS, XP_ACTIONS } from "@/lib/constants";
import { createClient } from "@/lib/supabase/client";

interface XpState {
  xp: number;
  level: number;
  title: string;
}

const NEW_MEMBER: XpState = { xp: 0, level: 1, title: LEVELS[0].title };

export default function XpPage() {
  const [state, setState] = useState<XpState | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    async function load() {
      const supabase = createClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("not signed in");
      const { data, error } = await supabase
        .from("nexgigs_user_xp")
        .select("total_xp, current_level, level_title")
        .eq("user_id", user.id)
        .maybeSingle();
      if (error) throw error;
      setState(data ? {
        xp: Number(data.total_xp ?? 0),
        level: Number(data.current_level ?? 1),
        title: String(data.level_title ?? LEVELS[0].title),
      } : NEW_MEMBER);
    }
    load().catch((error: unknown) => {
      console.error("rewards.load", error);
      setFailed(true);
    });
  }, []);

  const next = state && LEVELS.find((level) => level.level === state.level + 1);

  return (
    <div className="max-w-lg mx-auto px-4 py-4">
      <BackButton fallbackHref="/profile/me" />
      <h1 className="text-xl font-bold text-foreground mb-4">XP and levels</h1>

      {failed && <Notice tone="danger" className="mb-4">We couldn&apos;t load your XP. Refresh the page to try again.</Notice>}
      {!state && !failed && (
        <div className="py-10 flex justify-center">
          <Loader2 aria-label="Loading your XP" className="w-6 h-6 animate-spin text-fg-subtle" />
        </div>
      )}
      {state && (
        <div className="p-4 rounded-xl bg-card border border-line mb-6">
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="text-sm text-fg-muted">Your XP</div>
              <div className="text-3xl font-bold tabular-nums text-accent-ink">{state.xp.toLocaleString("en-US")}</div>
            </div>
            <div className="text-right">
              <div className="text-sm text-fg-muted">Level {state.level}</div>
              <div className="text-sm font-bold text-foreground">{state.title}</div>
            </div>
          </div>
          {next && (
            <p className="mt-3 text-xs text-fg-muted">
              Next level: {next.title}, at {next.xp_required.toLocaleString("en-US")} XP
            </p>
          )}
        </div>
      )}

      <h2 className="text-base font-bold text-foreground mb-2">How to earn XP</h2>
      <p className="flex items-start gap-2 text-sm text-fg-muted mb-6">
        <Zap aria-hidden="true" className="mt-0.5 w-4 h-4 flex-shrink-0 text-accent-ink" />
        <span>Write a review after a gig, longer than 20 characters: {XP_ACTIONS.detailed_review_left} XP.</span>
      </p>

      <h2 className="text-base font-bold text-foreground mb-2">Spending XP</h2>
      <p className="text-sm text-fg-muted">
        You can&apos;t spend XP on anything yet. What you earn stays on your account.
      </p>
    </div>
  );
}
