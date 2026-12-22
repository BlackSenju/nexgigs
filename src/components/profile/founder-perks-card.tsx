"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { BadgeCheck, Loader2 } from "lucide-react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { cn } from "@/lib/utils";
import { chooseFounderPlan, getMyFounderPerks, type MyFounderPerks } from "@/lib/actions/founder-perks";
import { FOUNDER_PERK_MONTHS, FOUNDER_PERK_PLANS, FOUNDER_PERK_PLAN_INFO, type FounderPerkPlan } from "@/lib/founder-perks";

/** "2027-08-31" as "August 31, 2027", without the browser's time zone moving the day. */
function longDate(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
}

function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "America/Chicago" });
}

/**
 * What the free plan is doing right now. Only says it "is on" when a picked
 * plan is actually on: before a pick, or while a paid plan is kept, it isn't.
 */
function freePlanLine(perks: MyFounderPerks): string {
  if (perks.ended) return "Your free months are over. Thanks for being one of the first 100.";
  const until = perks.lastDay ? `through ${longDate(perks.lastDay)}` : `for ${FOUNDER_PERK_MONTHS} months from launch day`;
  if (!perks.plan) return `Pick a plan below. It's free ${until}.`;
  if (perks.paidPlanKept) return `Your free plan is saved and runs ${until}.`;
  return perks.lastDay ? `Your free plan runs ${until}.` : `Your free plan is on now, and runs ${until}.`;
}

/**
 * Settings card for Founding 100 members: their number, and the free plan
 * they pick (once, with one switch in the first 30 days). Shows nothing for
 * everyone else.
 */
export function FounderPerksCard() {
  const [perks, setPerks] = useState<MyFounderPerks | null>(null);
  const [saving, setSaving] = useState<FounderPerkPlan | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // The plan they asked to switch to, waiting on "are you sure".
  const [switchTo, setSwitchTo] = useState<FounderPerkPlan | null>(null);

  useEffect(() => {
    getMyFounderPerks().then((result) => {
      if (result.ok) setPerks(result.perks);
      // A load failure just hides the card; the perks are still there next visit.
      else console.error("[founder-perks-card]", result.error);
    });
  }, []);

  if (!perks) return null;

  /** The first pick saves straight away; a switch asks first, since there's only one. */
  function pick(plan: FounderPerkPlan) {
    if (perks?.plan && perks.plan !== plan) setSwitchTo(plan);
    else void save(plan);
  }

  async function save(plan: FounderPerkPlan) {
    setSwitchTo(null);
    setSaving(plan);
    setNotice(null);
    const result = await chooseFounderPlan(plan);
    setSaving(null);
    if (!result.ok) {
      setNotice(result.error);
      return;
    }
    setPerks(result.perks);
    setNotice(`${FOUNDER_PERK_PLAN_INFO[plan].name} is yours.`);
  }

  const canChange = !perks.ended && (!perks.plan || perks.switchUntil !== null);

  return (
    <div className="p-4 rounded-xl bg-brand-orange/5 border border-brand-orange/30 mb-4">
      <h3 className="text-sm font-bold text-foreground mb-1 flex items-center gap-2">
        <BadgeCheck className="w-4 h-4 text-accent-ink" /> Founding member #{perks.number}
      </h3>
      <p className="text-xs text-zinc-400 mb-3">
        Your badge shows on your profile, shop, listings and messages. {freePlanLine(perks)}
      </p>

      {!perks.ended && (
        <>
          <p className="text-xs font-semibold text-zinc-300 mb-2">
            {perks.plan ? "Your free plan" : "Pick your free plan"}
          </p>
          <div className="grid sm:grid-cols-2 gap-2">
            {FOUNDER_PERK_PLANS.map((plan) => {
              const chosen = perks.plan === plan;
              return (
                <button
                  key={plan}
                  type="button"
                  onClick={() => pick(plan)}
                  disabled={chosen || !canChange || saving !== null}
                  aria-pressed={chosen}
                  className={cn(
                    "text-left p-3 rounded-lg border transition-colors",
                    chosen ? "border-brand-orange bg-brand-orange/10" : "border-line hover:border-brand-orange/50",
                    !chosen && !canChange && "opacity-50 cursor-not-allowed",
                  )}
                >
                  <span className="flex items-center justify-between text-sm font-bold text-foreground">
                    {FOUNDER_PERK_PLAN_INFO[plan].name}
                    {saving === plan && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    {chosen && <span className="text-[10px] font-semibold text-accent-ink">Yours</span>}
                  </span>
                  <span className="block mt-0.5 text-xs text-zinc-400">{FOUNDER_PERK_PLAN_INFO[plan].forWho}</span>
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-[11px] text-zinc-500">
            {!perks.plan
              ? "After you pick, you can switch once in the first 30 days."
              : perks.switchUntil
                ? `You can switch once, until ${shortDate(perks.switchUntil)}.`
                : "Your plan is set for the rest of your free months."}
          </p>
          {perks.paidPlanKept && (
            <p className="mt-2 text-xs text-zinc-300">
              You already pay for a plan, so we left it as it is. Your free plan is saved: cancel the paid one on the{" "}
              <Link href="/subscription" className="font-semibold text-accent-ink underline">Subscription page</Link> and
              the free one turns on by itself, within a day of the paid month ending.
            </p>
          )}
        </>
      )}
      {notice && <p className="mt-2 text-xs text-zinc-300" role="status">{notice}</p>}

      <ConfirmDialog
        open={switchTo !== null}
        title={switchTo ? `Switch to ${FOUNDER_PERK_PLAN_INFO[switchTo].name}?` : "Switch plans?"}
        description="You can only switch once. After this, your free plan is set for the rest of your free months."
        confirmLabel="Switch plan"
        cancelLabel="Keep my plan"
        onConfirm={() => { if (switchTo) void save(switchTo); }}
        onCancel={() => setSwitchTo(null)}
      />
    </div>
  );
}
