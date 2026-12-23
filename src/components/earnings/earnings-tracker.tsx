"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Flame, Target, TrendingUp } from "lucide-react";
import { GoalForm } from "@/components/earnings/goal-form";
import {
  DEFAULT_GOALS, PERIODS, STREAK_DAYS, canSetGoals, earnedSince, periodStarts, streakDays,
  type EarningsGoals, type Period,
} from "@/lib/earnings-goals";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

interface Progress {
  earned: Record<Period, number>;
  goals: EarningsGoals;
  streak: number;
  canEdit: boolean;
}

async function loadProgress(): Promise<Progress | null> {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;

  const now = new Date();
  const starts = periodStarts(now);
  // Far enough back for the month, a week that began last month, and the streak.
  const since = new Date(now.getFullYear(), now.getMonth(), now.getDate() - Math.max(STREAK_DAYS, 31));
  const [plan, saved, finished] = await Promise.all([
    supabase.from("nexgigs_subscriptions").select("tier").eq("user_id", user.id).eq("status", "active").maybeSingle(),
    supabase.from("nexgigs_earnings_goals").select("daily, weekly, monthly").eq("user_id", user.id).maybeSingle(),
    supabase.from("nexgigs_hired_jobs").select("agreed_price, completed_at").eq("gigger_id", user.id)
      .in("status", ["completed", "payment_released"]).gte("completed_at", since.toISOString()),
  ]);
  // A wrong total is worse than no card.
  if (finished.error) throw finished.error;
  if (saved.error) console.error("[earnings-goals]", saved.error.message);

  const gigs = finished.data ?? [];
  const canEdit = canSetGoals(plan.data?.tier);
  return {
    earned: {
      daily: earnedSince(gigs, starts.daily),
      weekly: earnedSince(gigs, starts.weekly),
      monthly: earnedSince(gigs, starts.monthly),
    },
    // Saved goals are kept if the plan ends, and used again if it comes back.
    goals: canEdit && saved.data ? saved.data : DEFAULT_GOALS,
    streak: streakDays(gigs, now),
    canEdit,
  };
}

export function EarningsTracker() {
  const [period, setPeriod] = useState<Period>("daily");
  const [progress, setProgress] = useState<Progress | null>(null);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    loadProgress().then(setProgress, (error) => console.error("[earnings-tracker]", error));
  }, []);

  if (!progress) return null;

  const current = progress.earned[period];
  const goal = progress.goals[period];
  const percent = Math.min(100, (current / goal) * 100);
  const hitGoal = current >= goal;

  return (
    <div className="p-4 rounded-xl bg-card border border-line">
      <div className="flex items-center justify-between mb-2">
        <h3 className="text-sm font-bold text-foreground flex items-center gap-1.5">
          <Target className="w-4 h-4 text-accent-ink" />
          Earnings goal
        </h3>
        <div className="flex gap-1">
          {PERIODS.map((p) => (
            <button
              key={p}
              type="button"
              aria-pressed={period === p}
              onClick={() => setPeriod(p)}
              className={cn(
                "px-2 py-0.5 rounded text-xs font-medium transition-colors",
                period === p ? "bg-brand-orange text-accent-fg" : "text-zinc-500 hover:text-foreground",
              )}
            >
              {p.charAt(0).toUpperCase() + p.slice(1)}
            </button>
          ))}
        </div>
      </div>

      <div className="mb-2">
        <div className="flex items-center justify-between text-xs mb-1">
          <span className="text-foreground font-bold">${current.toFixed(0)}</span>
          <span className="text-zinc-500">${goal} goal</span>
        </div>
        <div className="h-2 rounded-full bg-zinc-800 overflow-hidden">
          <div
            className={cn("h-full rounded-full transition-all", hitGoal ? "bg-green-400" : "bg-brand-orange")}
            style={{ width: `${percent}%` }}
          />
        </div>
      </div>

      <div className="flex items-center gap-1.5">
        {hitGoal ? (
          <>
            <Flame className="w-3.5 h-3.5 text-green-400" />
            <span className="text-xs text-green-400 font-medium">Goal reached! Keep going!</span>
          </>
        ) : (
          <>
            <TrendingUp className="w-3.5 h-3.5 text-accent-ink" />
            <span className="text-xs text-zinc-400">
              ${Math.max(0, goal - current).toFixed(0)} to hit your {period} goal
            </span>
          </>
        )}
        {progress.streak > 1 && (
          <span className="ml-auto text-xs text-orange-400 flex items-center gap-0.5">
            <Flame className="w-3 h-3" /> {progress.streak}-day streak
          </span>
        )}
      </div>

      <div className="mt-2 border-t border-line pt-2">
        {editing ? (
          <GoalForm
            goals={progress.goals}
            onSaved={(goals) => { setProgress({ ...progress, goals }); setEditing(false); }}
            onCancel={() => setEditing(false)}
          />
        ) : progress.canEdit ? (
          <button type="button" onClick={() => setEditing(true)} className="block w-full text-center text-xs font-medium text-accent-ink hover:underline">
            Change your goals
          </button>
        ) : (
          <Link href="/subscription" className="block text-center text-xs text-zinc-500 transition-colors hover:text-accent-ink-hover">
            Set your own goals with Pro
          </Link>
        )}
      </div>
    </div>
  );
}
