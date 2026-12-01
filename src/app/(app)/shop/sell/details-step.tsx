"use client";

import { ArrowLeft, ArrowRight } from "lucide-react";
import { AIJobAssist } from "@/components/ui/ai-assist";
import { Button } from "@/components/ui/button";
import { Combobox } from "@/components/ui/combobox";
import { Input, Textarea } from "@/components/ui/input";
import { SERVICE_CATEGORIES } from "@/lib/constants";
import { ChoiceGroup, FormSection, StepActions } from "./form-parts";
import { PhotoPicker } from "./photo-picker";
import { ProductFields } from "./product-fields";
import {
  DELIVERY_METHODS, isSessionType,
  type ListingTypeConfig, type SelectedImage, type SellForm, type UpdateForm,
} from "./sell-config";
import { EventFields, SessionFields } from "./session-fields";

const CATEGORY_OPTIONS = SERVICE_CATEGORIES.map((category) => ({ value: category.name, label: category.name }));

interface DetailsStepProps {
  form: SellForm;
  updateForm: UpdateForm;
  typeConfig: ListingTypeConfig;
  isPro: boolean;
  images: SelectedImage[];
  photoError: string | null;
  onAddImage: (file: File) => void;
  onRemoveImage: (index: number) => void;
  onBack: () => void;
  onContinue: () => void;
}

/** Step 2: what the listing is, with the questions that fit its type. */
export function DetailsStep({
  form, updateForm, typeConfig, isPro, images, photoError, onAddImage, onRemoveImage, onBack, onContinue,
}: DetailsStepProps) {
  const canContinue = Boolean(form.title && form.category);

  return (
    <div className="space-y-8">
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
      {form.listingType === "experience" && <EventFields form={form} updateForm={updateForm} />}
      {form.listingType === "product" && <ProductFields form={form} updateForm={updateForm} isPro={isPro} />}

      {form.listingType === "digital" && (
        <FormSection
          title="Digital product details"
          description="Say in your description what file format the buyer gets and what's included."
        >
          <Input
            label="File format"
            value={form.fileFormat}
            onChange={(e) => updateForm({ fileFormat: e.target.value })}
            placeholder="e.g. PDF, MP3, PSD, ZIP, MP4"
          />
          <ChoiceGroup
            label="Delivery method"
            layout="columns"
            options={DELIVERY_METHODS}
            value={form.deliveryMethod}
            onChange={(value) => updateForm({ deliveryMethod: value })}
          />
        </FormSection>
      )}

      <PhotoPicker
        listingType={form.listingType}
        images={images}
        error={photoError}
        onAdd={onAddImage}
        onRemove={onRemoveImage}
      />

      <AIJobAssist
        title={form.title}
        description={form.description}
        category={form.category}
        onApplySuggestion={(text) => updateForm({ description: text })}
      />

      <StepActions note={canContinue ? undefined : "Add a category and a title to continue."}>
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
