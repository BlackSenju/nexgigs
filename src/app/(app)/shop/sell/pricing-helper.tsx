"use client";

import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { ProLockedLink } from "./form-parts";
import type { PricingSuggestion, SellForm, UpdateForm } from "./sell-config";

const PACKAGE_TIERS = ["basic", "standard", "premium"] as const;

interface PricingHelperProps {
  form: SellForm;
  updateForm: UpdateForm;
  isPro: boolean;
  loading: boolean;
  error: string | null;
  suggestion: PricingSuggestion | null;
  onRequest: () => void;
}

/** The AI pricing helper: a Pro feature that suggests a price and packages to start from. */
export function PricingHelper({ form, updateForm, isPro, loading, error, suggestion, onRequest }: PricingHelperProps) {
  return (
    <div className="space-y-3">
      {isPro ? (
        <Button variant="outline" className="w-full" loading={loading} disabled={!form.title} onClick={onRequest}>
          {!loading && <Sparkles aria-hidden="true" className="h-4 w-4" />}
          {loading ? "Getting a suggestion" : "Help me price this"}
        </Button>
      ) : (
        <ProLockedLink title="AI pricing suggestions" description="Upgrade to Pro to get AI pricing suggestions." />
      )}
      {error && <Notice tone="danger">{error}</Notice>}
      {suggestion && <SuggestionPanel form={form} updateForm={updateForm} suggestion={suggestion} />}
    </div>
  );
}

function SuggestionPanel({ form, updateForm, suggestion }: {
  form: SellForm;
  updateForm: UpdateForm;
  suggestion: PricingSuggestion;
}) {
  const { packages } = suggestion;
  const offersSubscriptionIdea = Boolean(suggestion.subscriptionSuggestion)
    && form.listingType === "service" && !form.recurringInterval;

  return (
    <div className="space-y-4 rounded-card border border-line bg-card p-4 shadow-card">
      <p className="eyebrow">AI suggestion</p>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-2xl font-bold tabular-nums tracking-tight text-foreground">${suggestion.suggestedPrice}</p>
          <p className="text-xs text-fg-muted">
            Suggested range ${suggestion.priceRange.low} – ${suggestion.priceRange.high}
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => updateForm({ price: String(suggestion.suggestedPrice) })}>
          Use this price
        </Button>
      </div>

      <p className="text-sm leading-6 text-fg-muted">{suggestion.reasoning}</p>

      {packages && (
        <div>
          <div className="mb-2 flex items-center justify-between gap-3">
            <h3 className="text-sm font-semibold text-foreground">Suggested packages</h3>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => updateForm({
                priceBasic: String(packages.basic.price),
                priceStandard: String(packages.standard.price),
                pricePremium: String(packages.premium.price),
                basicDescription: packages.basic.description,
                standardDescription: packages.standard.description,
                premiumDescription: packages.premium.description,
              })}
            >
              Apply all packages
            </Button>
          </div>
          <ul className="grid gap-2 sm:grid-cols-3">
            {PACKAGE_TIERS.map((tier) => (
              <li key={tier} className="rounded-control border border-line bg-surface-raised p-3">
                <p className="text-xs capitalize text-fg-muted">{tier}</p>
                <p className="text-base font-semibold tabular-nums text-foreground">${packages[tier].price}</p>
                <p className="mt-1 text-xs leading-5 text-fg-muted">{packages[tier].description}</p>
              </li>
            ))}
          </ul>
        </div>
      )}

      {suggestion.tips.length > 0 && (
        <ul className="list-disc space-y-1 pl-5 text-sm leading-6 text-fg-muted">
          {suggestion.tips.map((tip, index) => <li key={index}>{tip}</li>)}
        </ul>
      )}

      {offersSubscriptionIdea && (
        <div className="rounded-control border border-line bg-surface-raised p-3">
          <h3 className="text-sm font-semibold text-foreground">Subscription idea</h3>
          <p className="mt-1 text-sm leading-6 text-fg-muted">{suggestion.subscriptionSuggestion}</p>
          <Button variant="outline" size="sm" className="mt-3" onClick={() => updateForm({ recurringInterval: "monthly" })}>
            Make this a monthly subscription
          </Button>
        </div>
      )}

      <p className="text-xs leading-5 text-fg-subtle">Written by AI as a starting point. Check it against your own costs.</p>
    </div>
  );
}
