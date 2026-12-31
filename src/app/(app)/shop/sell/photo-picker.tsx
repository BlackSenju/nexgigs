"use client";

import { useRef } from "react";
import { ImagePlus, X } from "lucide-react";
import { Notice } from "@/components/ui/notice";
import { FormSection } from "./form-parts";
import { MAX_PHOTOS, type SelectedImage } from "./sell-config";

function photoAdvice(listingType: string) {
  if (listingType === "product") return "Show your product from more than one angle.";
  if (listingType === "digital") return "Show a preview or mockup of what the buyer gets.";
  return "Show your workspace, past results, or a professional headshot.";
}

/** Chooses up to five photos. They upload when the listing is published. */
export function PhotoPicker({ listingType, images, adding, error, onAdd, onRemove }: {
  listingType: string;
  images: SelectedImage[];
  /** A picked photo is being made ready. */
  adding: boolean;
  error: string | null;
  onAdd: (file: File) => void;
  onRemove: (index: number) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <FormSection
      title="Photos"
      optional
      description={`${photoAdvice(listingType)} Up to ${MAX_PHOTOS} photos.`}
    >
      {images.length > 0 && (
        <ul className="flex gap-3 overflow-x-auto pb-1">
          {images.map((image, index) => (
            <li
              key={image.preview}
              className="relative h-24 w-24 shrink-0 overflow-hidden rounded-control border border-line bg-surface-raised"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={image.preview} alt={`Photo ${index + 1}`} className="h-full w-full object-cover" />
              <button
                type="button"
                aria-label={`Remove photo ${index + 1}`}
                onClick={() => onRemove(index)}
                className="absolute right-1 top-1 flex h-8 w-8 items-center justify-center rounded-full bg-background/80 text-foreground transition-colors hover:bg-background"
              >
                <X aria-hidden="true" className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {images.length < MAX_PHOTOS && (
        <>
          <button
            type="button"
            disabled={adding}
            onClick={() => inputRef.current?.click()}
            className="flex min-h-24 w-full flex-col items-center justify-center gap-2 rounded-control border border-dashed border-line-strong p-4 text-sm font-medium text-fg-muted transition-colors hover:border-fg-subtle hover:text-foreground"
          >
            <ImagePlus aria-hidden="true" className="h-5 w-5" />
            {adding ? "Adding photo..." : images.length === 0 ? "Add photos" : `Add more (${images.length}/${MAX_PHOTOS})`}
          </button>
          <input
            ref={inputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              onAdd(file);
              e.target.value = "";
            }}
          />
        </>
      )}

      {error && <Notice tone="danger">{error}</Notice>}
    </FormSection>
  );
}
