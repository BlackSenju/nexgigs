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
import { cn } from "@/lib/utils";
import { useState, useEffect } from "react";
import { createClient } from "@/lib/supabase/client";
import { useSearchParams } from "next/navigation";
import { Notice } from "@/components/ui/notice";

// Features marked with ⚡ are coming soon
const GIGGER_TIERS = [
  {
    key: "free",
    name: "Free Gigger",
    price: 0,
    icon: Zap,
    features: [
      { text: "Unlimited job applications & posting", built: true },
      { text: "Full messaging", built: true },
      { text: "Portfolio & shop listings", built: true },
      { text: "Keep 100% of what you earn on gigs", built: true },
      { text: "AI Profile Builder", built: true },
      { text: "3 AI assists per day", built: true },
      { text: "1 AI rewrite per day", built: true },
      { text: "Distance & Near Me sorting", built: true },
      { text: "XP rewards & badges", built: true },
    ],
  },
  {
    key: "pro",
    name: "Pro Gigger",
    price: 7.99,
    icon: Crown,
    popular: true,
    features: [
      { text: "Everything in Free", built: true },
      { text: "10 AI assists/day + unlimited rewrites", built: true },
      { text: "AI Pricing Suggestions (3/day)", built: true },
      { text: "Bundle deals & package tiers", built: true },
      { text: "Pro badge on profile", built: true },
      { text: "Listed ahead of free giggers when you apply", built: true },
      { text: "A lift in Instant Match", built: true },
      { text: "Instant job alerts", built: true },
      { text: "AI Instant Match (5/day)", built: true },
      { text: "Earnings Goals Tracker", built: true },
      { text: "High Demand Alerts", built: true },
      { text: "Open Today posts (1 a day)", built: false },
    ],
  },
  {
    key: "elite",
    name: "Elite Gigger",
    price: 14.99,
    icon: Rocket,
    features: [
      { text: "Everything in Pro", built: true },
      { text: "Unlimited AI features", built: true },
      { text: "Elite badge on profile", built: true },
      { text: "Listed first when you apply", built: true },
      { text: "A bigger lift in Instant Match", built: true },
      { text: "AI Conversation Assist", built: true },
      { text: "AI Job Matching (5/day)", built: true },
      { text: "Unlimited Open Today posts", built: false },
      { text: "3 slow-day boosts a month", built: false },
      { text: "Free instant payouts", built: false },
      { text: "Yearly tax summary", built: false },
      { text: "Priority customer support", built: false },
    ],
  },
];

const BUSINESS_TIERS = [
  {
    key: "business_starter",
    name: "Business Starter",
    price: 29.99,
    icon: Building2,
    features: [
      { text: "Company profile page", built: true },
      { text: "Unlimited job posting", built: true },
      { text: "Full messaging with giggers", built: true },
      { text: "7% service fee on hires (save 30%)", built: true },
      { text: "AI-powered job descriptions", built: true },
      { text: "Business badge on listings", built: true },
      { text: "Applicant management dashboard", built: true },
      { text: "AI Instant Match", built: true },
    ],
  },
  {
    key: "business_growth",
    name: "Business Growth",
    price: 79.99,
    icon: TrendingUp,
    popular: true,
    features: [
      { text: "Everything in Starter", built: true },
      { text: "5% service fee (save 50%)", built: true },
      { text: "Unlimited AI features", built: true },
      { text: "Talent pool (save giggers)", built: true },
      { text: "Analytics dashboard", built: true },
      { text: "Invoice generation", built: true },
      { text: "Priority support", built: false },
    ],
  },
  {
    key: "enterprise",
    name: "Enterprise",
    price: 199.99,
    icon: Gem,
    features: [
      { text: "Everything in Growth", built: true },
      { text: "3% service fee (save 70%)", built: true },
      { text: "Dedicated account manager", built: false },
      { text: "Bulk hiring tools", built: true },
      { text: "Custom branding", built: false },
    ],
  },
];

function SubscriptionPageInner() {
  const [currentTier, setCurrentTier] = useState("free");
  const [loading, setLoading] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [tab, setTab] = useState<"gigger" | "business">("gigger");
  const searchParams = useSearchParams();

  useEffect(() => {
    if (searchParams.get("success") === "true") {
      setSuccess(true);
      const tier = searchParams.get("tier");
      if (tier) setCurrentTier(tier);
    }

    if (searchParams.get("tab") === "business") {
      setTab("business");
    }

    const supabase = createClient();
    supabase.auth.getUser().then(({ data }) => {
      if (!data.user) return;
      supabase
        .from("nexgigs_subscriptions")
        .select("tier, status")
        .eq("user_id", data.user.id)
        .eq("status", "active")
        .order("created_at", { ascending: false })
        .limit(1)
        .then(({ data: subs }) => {
          if (subs && subs.length > 0) {
            setCurrentTier(subs[0].tier);
            // Auto-select the right tab based on current tier
            const businessTierKeys = ["business_starter", "business_growth", "enterprise"];
            if (businessTierKeys.includes(subs[0].tier)) {
              setTab("business");
            }
          }
        });
    });
  }, [searchParams]);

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
      <h1 className="text-xl font-bold text-foreground mb-1">Upgrade Your Plan</h1>
      <p className="text-sm text-zinc-400 mb-4">
        {tab === "gigger"
          ? "Get seen first, get booked more, and keep 100% of what you earn on every plan."
          : "Hire local talent at scale with powerful business tools."}
      </p>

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

      {success && (
        <div className="mb-4 p-3 rounded-xl bg-green-900/30 border border-green-700/50 text-center">
          <CheckCircle className="w-5 h-5 text-green-400 mx-auto" />
          <p className="mt-1 text-sm text-green-300">Subscription activated! Your plan is now active.</p>
        </div>
      )}

      <div className="space-y-4">
        {tiers.map((tier) => {
          const isCurrent = tier.key === currentTier;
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
                  <div key={f.text} className="flex items-center gap-2 text-sm">
                    <CheckCircle className={cn("w-3.5 h-3.5 flex-shrink-0", f.built ? "text-accent-ink" : "text-zinc-600")} />
                    <span className={f.built ? "text-zinc-300" : "text-zinc-500"}>{f.text}</span>
                    {!f.built && <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-zinc-800 text-zinc-500 font-medium">Soon</span>}
                  </div>
                ))}
              </div>
              <Button
                className="w-full mt-4"
                variant={isCurrent ? "secondary" : tier.popular ? "primary" : "outline"}
                disabled={isCurrent || loading === tier.key}
                onClick={() => handleSubscribe(tier.key)}
              >
                {loading === tier.key ? (
                  <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Processing...</>
                ) : isCurrent ? (
                  "Current Plan"
                ) : tier.price === 0 ? (
                  "Free"
                ) : (
                  "Subscribe Now"
                )}
              </Button>
            </div>
          );
        })}
      </div>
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
