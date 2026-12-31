"use client";

import { type ReactNode, useState } from "react";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ListingHelper, SuggestedPriceRange } from "@/components/listing-helper";
import { CategoryField, CrewFields, DetailsFields, LocationFields, PayTypeField, PriceFields, type FieldProps } from "./fields";

interface StepProps extends FieldProps {
  onContinue: () => void;
}

/** The heading and body every step shares. The heading takes focus when the step changes. */
export function StepSection({ title, description, children }: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby="post-step-title" className="space-y-6">
      <div>
        <h2 id="post-step-title" tabIndex={-1} className="section-title focus:outline-none">{title}</h2>
        {description && <p className="mt-1 text-sm leading-6 text-fg-muted">{description}</p>}
      </div>
      {children}
    </section>
  );
}

function ContinueButton({ children = "Continue", ...props }: { children?: ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <Button type="button" size="lg" className="w-full" {...props}>
      {children} <ArrowRight aria-hidden="true" className="h-4 w-4" />
    </Button>
  );
}

export function CategoryStep({ form, updateForm, onContinue }: StepProps) {
  // Picking a category moves on, so the cards wait while a draft is being written.
  const [drafting, setDrafting] = useState(false);
  return (
    <StepSection title="What kind of help do you need?" description="Pick the category that fits best, or start from one line.">
      <ListingHelper
        kind="gig"
        fields={{ title: form.title, description: form.description, category: form.category, priceRange: form.suggestedRange ?? null }}
        onFill={({ priceRange, ...draft }) => updateForm({ ...draft, suggestedRange: priceRange })}
        onBusyChange={setDrafting}
      />
      <fieldset disabled={drafting} className="min-w-0 space-y-6 disabled:opacity-60">
        <CategoryField form={form} updateForm={updateForm} onPick={onContinue} />
        <ContinueButton onClick={onContinue} disabled={!form.category} />
      </fieldset>
    </StepSection>
  );
}

export function DetailsStep({ form, updateForm, onContinue }: StepProps) {
  return (
    <StepSection title="Describe the gig">
      <DetailsFields form={form} updateForm={updateForm} />
      <ContinueButton onClick={onContinue} disabled={!form.title} />
    </StepSection>
  );
}

export function LocationStep({ form, updateForm, onContinue }: StepProps) {
  return (
    <StepSection title="Where is the gig?" description="We use this to show your gig to people nearby.">
      <LocationFields form={form} updateForm={updateForm} />
      <ContinueButton onClick={onContinue} />
    </StepSection>
  );
}

export function PricingStep({ form, updateForm, onContinue }: StepProps) {
  const { suggestedRange } = form;
  return (
    <StepSection title="Set your budget">
      {suggestedRange && (
        <SuggestedPriceRange
          range={suggestedRange}
          action={(
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => updateForm({ pricingType: "range", priceMin: String(suggestedRange.low), priceMax: String(suggestedRange.high) })}
            >
              Use this range
            </Button>
          )}
        />
      )}
      <PayTypeField form={form} updateForm={updateForm} />
      <PriceFields form={form} updateForm={updateForm} />
      <CrewFields form={form} updateForm={updateForm} />
      <ContinueButton onClick={onContinue}>Review gig</ContinueButton>
    </StepSection>
  );
}
