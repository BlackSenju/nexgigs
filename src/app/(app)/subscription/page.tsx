"use client";

import { Suspense } from "react";

import {
  CheckCircle,
  Zap,
  Crown,
  Rocket,
  Building2,
  TrendingUp,
  Gem,
  Loader2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { BackButton } from "@/components/ui/back-button";
import { BUSINESS_PLANS, GIGGER_PLANS, NOT_AVAILABLE_YET } from "@/lib/plan-features";
import { cn } from "@/lib/utils";
import { useState, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { Notice } from "@/components/ui/notice";
import { YourPlanCard } from "@/components/subscription/your-plan-card";
import { getMyPlan, refreshMyPlan } from "@/lib/actions/plan";
import { formatPlanDate, isPlanTier, switchBlockedReason, type MyPlan } from "@/lib/plan-billing";
import { SUBSCRIPTION_TIERS } from "@/lib/subscription-config";

const GIGGER_TIERS = [
  { key: "free", name: "Free Gigger", price: 0, icon: Zap, popular: false, features: GIGGER_PLANS.free },
  { key: "pro", name: "Pro Gigger", price: 7.99, icon: Crown, popular: true, features: GIGGER_PLANS.pro },
  { key: "elite", name: "Elite Gigger", price: 14.99, icon: Rocket, popular: false, features: GIGGER_PLANS.elite },
];

const BUSINESS_TIERS = [
  { key: "business_starter", name: "Business Starter", price: 29.99, icon: Building2, popular: false, features: BUSINESS_PLANS.business_starter },
  { key: "business_growth", name: "Business Growth", price: 79.99, icon: TrendingUp, popular: true, features: BUSINESS_PLANS.business_growth },
  { key: "enterprise", name: "Enterprise", price: 199.99, icon: Gem, popular: false, features: BUSINESS_PLANS.enterprise },
];

const BUSINESS_KEYS = BUSINESS_TIERS.map((tier) => tier.key);

/** What the button on another plan does, for someone who already pays for one. */
function switchLabel(plan: MyPlan, next: string): { button: string; note: string } | null {
  if (plan.kind !== "paid" || !isPlanTier(next) || !isPlanTier(plan.tier) || next === plan.tier) return null;
  if (SUBSCRIPTION_TIERS[next].price > SUBSCRIPTION_TIERS[plan.tier].price) {
    return { button: "Switch now", note: "Starts right away. You pay only the difference for the rest of this month." };
  }
  const start = plan.date ? ` on ${formatPlanDate(plan.date)}` : "";
  return { button: "Switch to this plan", note: `Starts when the month you paid for ends${start}.` };
}

function SubscriptionPageInner() {
  const [plan, setPlan] = useState<MyPlan | null>(null);
  const [loading, setLoading] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const searchParams = useSearchParams();
  const [tab, setTab] = useState<"gigger" | "business">(searchParams.get("tab") === "business" ? "business" : "gigger");

  const justPaid = searchParams.get("success") === "true";
  const fromStripe = justPaid || searchParams.get("billing") === "done";

  useEffect(() => {
    let left = false;
    (fromStripe ? refreshMyPlan() : getMyPlan())
      .then((result) => {
        if (left) return;
        if (!result.ok) { setNotice(result.error); return; }
        setPlan(result.plan);
        if (BUSINESS_KEYS.includes(result.plan.tier)) setTab("business");
      })
      .catch(() => { if (!left) setNotice("We couldn't load your plan. Please refresh the page."); });
    return () => { left = true; };
  }, [fromStripe]);

  const currentTier = plan?.tier ?? null;
  const switchBlocked = plan ? switchBlockedReason(plan) : null;
  const planIsOn = plan !== null && plan.kind === "paid" && plan.state !== "paused";

  async function handleSubscribe(tier: string) {
    if (tier === "free" || tier === currentTier) return;
    setLoading(tier);
    setNotice(null);
    try {
      const res = await fetch("/api/stripe/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tier }),
      });
      const data = await res.json();
      if (data.url) {
        window.location.href = data.url;
      } else {
        setNotice(typeof data.error === "string" ? data.error : "We couldn't start checkout. Please try again.");
        setLoading(null);
      }
    } catch {
      setNotice("We couldn't start checkout. Check your connection and try again.");
      setLoading(null);
    }
  }

  const tiers = tab === "gigger" ? GIGGER_TIERS : BUSINESS_TIERS;

  return (
    <div className="max-w-2xl mx-auto px-4 py-4">
      <BackButton fallbackHref="/settings" />
      {notice && <Notice tone="danger" className="mb-4">{notice}</Notice>}
      <h1 className="text-xl font-bold text-foreground mb-1">{plan && plan.kind !== "free" ? "Plans and billing" : "Upgrade Your Plan"}</h1>
      <p className="text-sm text-zinc-400 mb-4">
        {tab === "gigger"
          ? "Get seen first, get booked more, and keep 100% of what you earn on every plan."
          : "Hire local talent at scale with powerful business tools."}
      </p>

      {justPaid && plan && (planIsOn
        ? <Notice tone="success" className="mb-4">Your plan is on. Thanks for subscribing!</Notice>
        : <Notice className="mb-4">We&apos;re waiting for Stripe to confirm your payment. Refresh this page in a minute.</Notice>)}
      {plan && <YourPlanCard plan={plan} onChange={setPlan} />}

      {/* Tab Toggle */}
      <div className="flex rounded-lg bg-zinc-900 border border-line p-1 mb-6">
        <button
          onClick={() => setTab("gigger")}
          className={cn(
            "flex-1 py-2 px-3 rounded-md text-sm font-semibold transition-colors",
            tab === "gigger"
              ? "bg-brand-orange text-accent-fg"
              : "text-zinc-400 hover:text-foreground"
          )}
        >
          For Giggers
        </button>
        <button
          onClick={() => setTab("business")}
          className={cn(
            "flex-1 py-2 px-3 rounded-md text-sm font-semibold transition-colors",
            tab === "business"
              ? "bg-brand-orange text-accent-fg"
              : "text-zinc-400 hover:text-foreground"
          )}
        >
          For Businesses
        </button>
      </div>

      {switchBlocked && <p className="mb-4 text-sm text-fg-muted">{switchBlocked}</p>}

      <div className="space-y-4">
        {tiers.map((tier) => {
          const isCurrent = tier.key === currentTier;
          const change = plan ? switchLabel(plan, tier.key) : null;
          return (
            <div
              key={tier.key}
              className={cn(
                "p-4 rounded-xl border",
                tier.popular ? "border-brand-orange bg-brand-orange/5" : isCurrent ? "border-zinc-600 bg-card" : "border-line bg-card"
              )}
            >
              {tier.popular && <span className="text-xs font-medium text-accent-ink mb-2 block">Recommended</span>}
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <tier.icon className={cn("w-5 h-5", tier.popular ? "text-accent-ink" : "text-zinc-400")} />
                  <h3 className="text-lg font-bold text-foreground">{tier.name}</h3>
                </div>
                <div className="text-right">
                  {tier.price === 0 ? (
                    <span className="text-lg font-bold text-foreground">Free</span>
                  ) : (
                    <>
                      <span className="text-2xl font-bold text-foreground">${tier.price}</span>
                      <span className="text-xs text-zinc-500">/mo</span>
                    </>
                  )}
                </div>
              </div>
              <div className="mt-3 space-y-1.5">
                {tier.features.map((f) => (
                  <div key={f} className="flex items-center gap-2 text-sm">
                    <CheckCircle className="w-3.5 h-3.5 flex-shrink-0 text-accent-ink" />
                    <span className="text-zinc-300">{f}</span>
                  </div>
                ))}
              </div>
              <Button
                className="w-full mt-4"
                variant={isCurrent ? "secondary" : tier.popular ? "primary" : "outline"}
                disabled={plan === null || isCurrent || tier.price === 0 || loading !== null || switchBlocked !== null}
                onClick={() => handleSubscribe(tier.key)}
              >
                {loading === tier.key ? (
                  <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Processing...</>
                ) : isCurrent ? (
                  "Current Plan"
                ) : tier.price === 0 ? (
                  "Free"
                ) : (
                  change?.button ?? "Subscribe Now"
                )}
              </Button>
              {change && !switchBlocked && <p className="mt-2 text-center text-xs text-fg-muted">{change.note}</p>}
            </div>
          );
        })}
      </div>

      <section aria-labelledby="not-available-yet" className="mt-8 border-t border-line pt-6">
        <h2 id="not-available-yet" className="text-base font-bold text-foreground">Not available yet</h2>
        <p className="mt-1 text-sm text-fg-muted">
          We&apos;d like to add these, but they&apos;re not part of any plan today. Choose a plan for what it includes now.
        </p>
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-fg-muted">
          {NOT_AVAILABLE_YET[tab].map((feature) => <li key={feature}>{feature}</li>)}
        </ul>
      </section>
    </div>
  );
}

export default function SubscriptionPage() {
  return (
    <Suspense fallback={<div className="max-w-2xl mx-auto px-4 py-20 flex justify-center"><div className="w-6 h-6 border-2 border-brand-orange/30 border-t-brand-orange rounded-full animate-spin" /></div>}>
      <SubscriptionPageInner />
    </Suspense>
  );
}
