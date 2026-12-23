"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { BackButton } from "@/components/ui/back-button";
import { Notice } from "@/components/ui/notice";
import { LEVELS, XP_ACTIONS } from "@/lib/constants";
import { FIRST_BADGE_LEVEL } from "@/lib/levels";
import { createClient } from "@/lib/supabase/client";

interface XpState {
  xp: number;
  level: number;
  title: string;
}

/** Every way to earn XP, as the database gives it (20261226000000_xp_awards.sql). */
const WAYS_TO_EARN = [
  { label: "A gig is finished and paid out, for the gigger and the hirer", xp: XP_ACTIONS.gig_complete },
  { label: "You finish your first gig", xp: XP_ACTIONS.first_gig_ever },
  { label: "You finish 5 gigs", xp: XP_ACTIONS.five_gigs_milestone },
  { label: "You finish 10 gigs", xp: XP_ACTIONS.ten_gigs_milestone },
  { label: "You finish 25 gigs", xp: XP_ACTIONS.twentyfive_gigs_milestone },
  { label: "You finish 50 gigs", xp: XP_ACTIONS.fifty_gigs_milestone },
  { label: "You get a 5-star review (4.5 or more overall), once it shows", xp: XP_ACTIONS.five_star_rating },
  { label: "You write a review of more than 20 characters after a gig", xp: XP_ACTIONS.detailed_review_left },
];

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
      <ul className="mb-6 divide-y divide-line rounded-xl border border-line bg-card">
        {WAYS_TO_EARN.map(({ label, xp }) => (
          <li key={label} className="flex items-start justify-between gap-4 px-4 py-3 text-sm">
            <span className="text-fg-muted">{label}</span>
            <span className="whitespace-nowrap font-semibold tabular-nums text-foreground">{xp.toLocaleString("en-US")} XP</span>
          </li>
        ))}
      </ul>

      <h2 className="text-base font-bold text-foreground mb-2">What levels get you</h2>
      <p className="mb-3 text-sm text-fg-muted">
        From level {FIRST_BADGE_LEVEL}, a badge with your level shows on your profile, your gigs, your shop listings and
        your applications. It shows how active you&apos;ve been. It doesn&apos;t change where you&apos;re listed, and you
        can&apos;t spend XP.
      </p>
      <ol className="divide-y divide-line rounded-xl border border-line bg-card">
        {LEVELS.map(({ level, title, xp_required }) => (
          <li
            key={level}
            aria-current={state?.level === level ? "step" : undefined}
            className="flex items-center justify-between gap-4 px-4 py-3 text-sm text-fg-muted aria-[current=step]:font-semibold aria-[current=step]:text-foreground"
          >
            <span>Level {level} &middot; {title}{state?.level === level && " (you)"}</span>
            <span className="whitespace-nowrap tabular-nums">{xp_required.toLocaleString("en-US")} XP</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
