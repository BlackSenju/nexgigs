"use client";

import { type ReactNode } from "react";
import { ArrowRight, Zap } from "lucide-react";
import { AIJobAssist, ContentChecker } from "@/components/ui/ai-assist";
import { Button } from "@/components/ui/button";
import { CityInput } from "@/components/ui/city-input";
import { Input, Textarea } from "@/components/ui/input";
import { StateSelect } from "@/components/ui/state-select";
import { SERVICE_CATEGORIES } from "@/lib/constants";
import { CheckRow, ChoiceCard, ChoiceGroup } from "./choice";
import { DURATION_TYPES, PRICING_TYPES, type GigForm, type UpdateForm } from "./form";

interface StepProps {
  form: GigForm;
  updateForm: UpdateForm;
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
  return (
    <StepSection title="What kind of help do you need?" description="Pick the category that fits best.">
      <ChoiceGroup label="Category" className="grid-cols-2">
        {SERVICE_CATEGORIES.map((cat) => (
          <ChoiceCard
            key={cat.slug}
            selected={form.category === cat.name}
            onClick={() => {
              updateForm({ category: cat.name });
              onContinue();
            }}
          >
            {cat.name}
          </ChoiceCard>
        ))}
      </ChoiceGroup>
      <ContinueButton onClick={onContinue} disabled={!form.category} />
    </StepSection>
  );
}

export function DetailsStep({ form, updateForm, onContinue }: StepProps) {
  return (
    <StepSection title="Describe the gig">
      <Input
        id="title"
        label="Title"
        placeholder="e.g. Need lawn mowed this weekend"
        value={form.title}
        onChange={(e) => updateForm({ title: e.target.value })}
      />
      <div className="space-y-2">
        <Textarea
          id="description"
          label="Description"
          placeholder="What needs to be done? Include details about the work, tools needed and timeline."
          rows={5}
          value={form.description}
          onChange={(e) => updateForm({ description: e.target.value })}
        />
        <ContentChecker content={`${form.title} ${form.description}`} />
        <AIJobAssist
          title={form.title}
          description={form.description}
          category={form.category}
          onApplySuggestion={(text) => updateForm({ description: text })}
        />
      </div>
      <ChoiceGroup legend="Gig type" className="grid-cols-3">
        {DURATION_TYPES.map((type) => (
          <ChoiceCard
            key={type}
            selected={form.durationType === type}
            onClick={() => updateForm({ durationType: type })}
            className="px-3 text-center"
          >
            {type}
          </ChoiceCard>
        ))}
      </ChoiceGroup>
      <CheckRow checked={form.isUrgent} onChange={(e) => updateForm({ isUrgent: e.target.checked })}>
        <Zap aria-hidden="true" className="h-4 w-4 text-fg-subtle" /> Mark as urgent
      </CheckRow>
      <ContinueButton onClick={onContinue} disabled={!form.title} />
    </StepSection>
  );
}

export function LocationStep({ form, updateForm, onContinue }: StepProps) {
  return (
    <StepSection title="Where is the gig?" description="We use this to show your gig to people nearby.">
      <CityInput
        id="city"
        label="City"
        value={form.city}
        onChange={(val) => updateForm({ city: val })}
        onSelect={(result) => {
          if (result.state) updateForm({ state: result.state });
          if (result.zipCode) updateForm({ zipCode: result.zipCode });
        }}
        state={form.state}
        placeholder="Start typing a city..."
      />
      <div className="grid grid-cols-2 gap-4">
        <StateSelect
          id="state"
          label="State"
          value={form.state}
          onChange={(val) => updateForm({ state: val })}
        />
        <Input
          id="zipCode"
          label="ZIP code"
          placeholder="53202"
          inputMode="numeric"
          maxLength={5}
          value={form.zipCode}
          onChange={(e) => updateForm({ zipCode: e.target.value })}
        />
      </div>
      <Input
        id="neighborhood"
        label="Neighborhood (optional)"
        placeholder="e.g. Bay View, Third Ward"
        value={form.neighborhood}
        onChange={(e) => updateForm({ neighborhood: e.target.value })}
      />
      <CheckRow checked={form.isRemote} onChange={(e) => updateForm({ isRemote: e.target.checked })}>
        This gig can be done remotely
      </CheckRow>
      <ContinueButton onClick={onContinue} />
    </StepSection>
  );
}

function PriceFields({ form, updateForm }: Pick<StepProps, "form" | "updateForm">) {
  if (form.pricingType === "fixed") {
    return (
      <Input id="price" label="Price ($)" type="number" placeholder="75"
        value={form.price} onChange={(e) => updateForm({ price: e.target.value })} />
    );
  }
  if (form.pricingType === "range") {
    return (
      <div className="grid grid-cols-2 gap-4">
        <Input id="priceMin" label="Minimum ($)" type="number" placeholder="50"
          value={form.priceMin} onChange={(e) => updateForm({ priceMin: e.target.value })} />
        <Input id="priceMax" label="Maximum ($)" type="number" placeholder="150"
          value={form.priceMax} onChange={(e) => updateForm({ priceMax: e.target.value })} />
      </div>
    );
  }
  if (form.pricingType === "hourly") {
    return (
      <Input id="hourlyRate" label="Hourly rate ($)" type="number" placeholder="25"
        value={form.hourlyRate} onChange={(e) => updateForm({ hourlyRate: e.target.value })} />
    );
  }
  if (form.pricingType === "open") {
    return (
      <p className="text-sm leading-6 text-fg-muted">
        People who apply send their own bids. You choose the offer you want.
      </p>
    );
  }
  return null;
}

export function PricingStep({ form, updateForm, onContinue }: StepProps) {
  return (
    <StepSection title="Set your budget">
      <ChoiceGroup legend="Pricing type" className="grid-cols-2">
        {PRICING_TYPES.map((option) => (
          <ChoiceCard
            key={option.key}
            selected={form.pricingType === option.key}
            onClick={() => updateForm({ pricingType: option.key })}
          >
            {option.label}
          </ChoiceCard>
        ))}
      </ChoiceGroup>

      <PriceFields form={form} updateForm={updateForm} />

      <div className="grid grid-cols-2 gap-4">
        <Input
          id="teamSize"
          label="People needed"
          type="number"
          min={1}
          value={form.teamSizeNeeded}
          onChange={(e) => updateForm({ teamSizeNeeded: e.target.value })}
        />
        <Input
          id="startDate"
          label="Start date"
          type="date"
          value={form.startDate}
          onChange={(e) => updateForm({ startDate: e.target.value })}
        />
      </div>

      <ContinueButton onClick={onContinue}>Review gig</ContinueButton>
    </StepSection>
  );
}
