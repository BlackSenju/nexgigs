"use client";

import { ArrowLeft } from "lucide-react";
import { SuggestedPriceRange } from "@/components/listing-helper";
import { Button } from "@/components/ui/button";
import { Combobox } from "@/components/ui/combobox";
import { CurrencyInput } from "@/components/ui/currency-input";
import { FeeBreakdown } from "@/components/ui/fee-breakdown";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { dollarsToCents } from "@/lib/shop-quote";
import { ChoiceGroup, FormSection, ProLockedLink, StepActions } from "./form-parts";
import { PricingHelper } from "./pricing-helper";
import { ReviewSummary } from "./review-summary";
import {
  BILLING_INTERVALS, REFUND_OPTIONS, priceSuffix, takesWeeklyPrice,
  type ListingTypeConfig, type PricingSuggestion, type SellForm, type UpdateForm,
} from "./sell-config";

type TierFields = {
  price: "priceBasic" | "priceStandard" | "pricePremium";
  description: "basicDescription" | "standardDescription" | "premiumDescription";
  /** Label and placeholder for the price, then for what's included: [packages, product bundles]. */
  priceLabel: [string, string];
  pricePlaceholder: [string, string];
  descriptionLabel: [string, string];
  descriptionPlaceholder: [string, string];
};

const TIERS: TierFields[] = [
  {
    price: "priceBasic", description: "basicDescription",
    priceLabel: ["Basic $", "Single $"], pricePlaceholder: ["25", "40"],
    descriptionLabel: ["Basic includes", "Single item"], descriptionPlaceholder: ["What's in Basic?", "e.g. T-shirt only"],
  },
  {
    price: "priceStandard", description: "standardDescription",
    priceLabel: ["Standard $", "2-Piece $"], pricePlaceholder: ["50", "70"],
    descriptionLabel: ["Standard includes", "2-Piece set"], descriptionPlaceholder: ["What's in Standard?", "e.g. Shirt + hat"],
  },
  {
    price: "pricePremium", description: "premiumDescription",
    priceLabel: ["Premium $", "Bundle $"], pricePlaceholder: ["100", "95"],
    descriptionLabel: ["Premium includes", "Full bundle"], descriptionPlaceholder: ["What's in Premium?", "e.g. Shirt + hat + bag"],
  },
];

function priceLabel(form: SellForm) {
  if (form.listingType === "subscription" || form.recurringInterval) return `Price per ${form.recurringInterval || "month"}`;
  return "Price";
}

function tierExample(listingType: string) {
  if (listingType === "product") return "Example: Single item vs 2-piece set vs Full collection.";
  if (listingType === "service" || listingType === "subscription") {
    return "Example: Basic = 30 min session, Standard = 1 hour, Premium = 1 hour + follow-up materials";
  }
  if (listingType === "experience") return "Example: Basic = group spot, Standard = front row, Premium = VIP + 1-on-1 time after";
  return "Example: Basic = template only, Standard = template + tutorial video, Premium = full bundle + email support";
}

interface PricingStepProps {
  form: SellForm;
  updateForm: UpdateForm;
  typeConfig: ListingTypeConfig;
  isPro: boolean;
  feeBps: number | null;
  pricingSuggestion: PricingSuggestion | null;
  pricingLoading: boolean;
  pricingError: string | null;
  onSuggestPricing: () => void;
  error: string | null;
  submitting: boolean;
  uploadingImages: boolean;
  onBack: () => void;
  onSubmit: () => void;
}

/** Step 3: the price, what the seller gets, optional packages, then a review and publish. */
export function PricingStep({
  form, updateForm, typeConfig, isPro, feeBps, pricingSuggestion, pricingLoading, pricingError, onSuggestPricing,
  error, submitting, uploadingImages, onBack, onSubmit,
}: PricingStepProps) {
  const isProduct = form.listingType === "product";
  const isService = form.listingType === "service";
  const variant = isProduct ? 1 : 0;
  const listLabel = `List for $${form.price || "0"}${priceSuffix(form)}`;

  return (
    <div className="space-y-8">
      <PricingHelper
        form={form}
        updateForm={updateForm}
        isPro={isPro}
        loading={pricingLoading}
        error={pricingError}
        suggestion={pricingSuggestion}
        onRequest={onSuggestPricing}
      />

      <FormSection title="Your price">
        {form.suggestedPriceLow && form.suggestedPriceHigh && (
          <SuggestedPriceRange range={{ low: Number(form.suggestedPriceLow), high: Number(form.suggestedPriceHigh) }} />
        )}
        <div className="space-y-3">
          <CurrencyInput
            label={priceLabel(form)}
            value={form.price}
            onChange={(value) => updateForm({ price: value })}
            min={1}
            placeholder="0.00"
          />
          <FeeBreakdown itemsCents={dollarsToCents(form.price)} feeBps={feeBps} />
        </div>

        {/* A service can also be offered on a schedule. */}
        {isService && !form.recurringInterval && !pricingSuggestion?.subscriptionSuggestion && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-line bg-card p-4">
            <p className="text-sm leading-6 text-fg-muted">You can also offer this as a subscription.</p>
            <Button variant="outline" size="sm" onClick={() => updateForm({ recurringInterval: "monthly" })}>
              Add subscription
            </Button>
          </div>
        )}
        {isService && form.recurringInterval && (
          <div className="space-y-2">
            <ChoiceGroup
              label="Billing frequency"
              layout="columns"
              options={BILLING_INTERVALS}
              value={form.recurringInterval}
              onChange={(value) => updateForm({ recurringInterval: value })}
            />
            <Button variant="ghost" size="sm" onClick={() => updateForm({ recurringInterval: "" })}>
              Remove subscription
            </Button>
          </div>
        )}
        {takesWeeklyPrice(form) && (
          <div className="space-y-2">
            <CurrencyInput
              label="Price per week (optional)"
              value={form.weeklyPrice}
              onChange={(value) => updateForm({ weeklyPrice: value })}
              min={1}
              placeholder="0.00"
            />
            <p className="text-xs leading-5 text-fg-subtle">
              Add one and customers choose to pay weekly or monthly.
            </p>
          </div>
        )}
      </FormSection>

      {isPro ? (
        <FormSection title={isProduct ? "Bundle deals" : "Package tiers"} optional description={tierExample(form.listingType)}>
          {TIERS.map((tier) => (
            <div key={tier.price} className="grid gap-3 sm:grid-cols-[9rem_minmax(0,1fr)]">
              <Input
                label={tier.priceLabel[variant]}
                inputMode="decimal"
                value={form[tier.price]}
                onChange={(e) => updateForm({ [tier.price]: e.target.value })}
                placeholder={tier.pricePlaceholder[variant]}
              />
              <Input
                label={tier.descriptionLabel[variant]}
                value={form[tier.description]}
                onChange={(e) => updateForm({ [tier.description]: e.target.value })}
                placeholder={tier.descriptionPlaceholder[variant]}
              />
            </div>
          ))}
        </FormSection>
      ) : (
        <ProLockedLink
          title="Bundle deals and package tiers"
          description="Offer more than one price on a listing with Pro."
        />
      )}

      <FormSection title="Refunds">
        <Combobox
          options={REFUND_OPTIONS}
          value={form.refundPolicy}
          onChange={(value) => updateForm({ refundPolicy: value })}
          label="Refund policy"
        />
        <p className="text-xs leading-5 text-fg-subtle">
          NexGigs reserves the right to mediate disputes and override refund policies to protect buyers.
        </p>
      </FormSection>

      <FormSection title="Review">
        <ReviewSummary form={form} typeConfig={typeConfig} />
      </FormSection>

      {error && <Notice tone="danger">{error}</Notice>}

      <StepActions note={form.price ? undefined : "Enter a price to publish."}>
        <Button variant="outline" size="lg" onClick={onBack} disabled={submitting}>
          <ArrowLeft aria-hidden="true" className="h-4 w-4" /> Back to details
        </Button>
        <Button size="lg" className="sm:flex-1" loading={submitting} onClick={onSubmit} disabled={submitting || !form.price}>
          {submitting ? (uploadingImages ? "Uploading photos..." : "Listing...") : listLabel}
        </Button>
      </StepActions>
    </div>
  );
}
