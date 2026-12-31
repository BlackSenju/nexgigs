"use client";

import { useState } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { ListingHelper, type DraftFields } from "@/components/listing-helper";
import { AIJobAssist } from "@/components/ui/ai-assist";
import { Button } from "@/components/ui/button";
import { Combobox } from "@/components/ui/combobox";
import { Input, Textarea } from "@/components/ui/input";
import { SERVICE_CATEGORIES } from "@/lib/constants";
import { FormSection, StepActions } from "./form-parts";
import { PhotoPicker } from "./photo-picker";
import { ProductFields } from "./product-fields";
import {
  isSessionType,
  type ListingTypeConfig, type SelectedImage, type SellForm, type UpdateForm,
} from "./sell-config";
import { SessionFields } from "./session-fields";

const CATEGORY_OPTIONS = SERVICE_CATEGORIES.map((category) => ({ value: category.name, label: category.name }));

interface DetailsStepProps {
  form: SellForm;
  updateForm: UpdateForm;
  typeConfig: ListingTypeConfig;
  images: SelectedImage[];
  photoError: string | null;
  onAddImage: (file: File) => void;
  onRemoveImage: (index: number) => void;
  onBack: () => void;
  onContinue: () => void;
}

/** Step 2: what the listing is, with the questions that fit its type. */
export function DetailsStep({
  form, updateForm, typeConfig, images, photoError, onAddImage, onRemoveImage, onBack, onContinue,
}: DetailsStepProps) {
  // A draft fills this step, so Continue waits for one that is being written.
  const [drafting, setDrafting] = useState(false);
  const canContinue = Boolean(form.title && form.category) && !drafting;
  const suggested = form.suggestedPriceLow && form.suggestedPriceHigh
    ? { low: Number(form.suggestedPriceLow), high: Number(form.suggestedPriceHigh) }
    : null;

  function fillFromDraft({ title, description, category, priceRange }: DraftFields) {
    updateForm({
      title,
      description,
      category,
      suggestedPriceLow: priceRange ? String(priceRange.low) : "",
      suggestedPriceHigh: priceRange ? String(priceRange.high) : "",
    });
  }

  return (
    <div className="space-y-8">
      <ListingHelper
        kind="shop"
        listingType={form.listingType}
        photo={images[0]?.file}
        fields={{ title: form.title, description: form.description, category: form.category, priceRange: suggested }}
        onFill={fillFromDraft}
        onBusyChange={setDrafting}
      />

      <FormSection title="The basics">
        <Combobox
          options={CATEGORY_OPTIONS}
          value={form.category}
          onChange={(value) => updateForm({ category: value })}
          label="Category"
          placeholder="Select a category..."
        />
        <Input
          label="Title"
          value={form.title}
          onChange={(e) => updateForm({ title: e.target.value })}
          placeholder={typeConfig.titlePlaceholder}
        />
        <Textarea
          label="Description"
          rows={5}
          value={form.description}
          onChange={(e) => updateForm({ description: e.target.value })}
          placeholder={typeConfig.descPlaceholder}
        />
      </FormSection>

      {isSessionType(form.listingType) && <SessionFields form={form} updateForm={updateForm} />}
      {form.listingType === "product" && <ProductFields form={form} updateForm={updateForm} />}

      <PhotoPicker
        listingType={form.listingType}
        images={images}
        error={photoError}
        onAdd={onAddImage}
        onRemove={onRemoveImage}
      />

      <AIJobAssist
        listingType="shop"
        title={form.title}
        description={form.description}
        category={form.category}
        onApplySuggestion={(text) => updateForm({ description: text })}
      />

      <StepActions note={drafting ? "Your draft is being written." : canContinue ? undefined : "Add a category and a title to continue."}>
        <Button variant="outline" onClick={onBack}>
          <ArrowLeft aria-hidden="true" className="h-4 w-4" /> Change listing type
        </Button>
        <Button className="sm:flex-1" onClick={onContinue} disabled={!canContinue}>
          Continue to Pricing <ArrowRight aria-hidden="true" className="h-4 w-4" />
        </Button>
      </StepActions>
    </div>
  );
}
