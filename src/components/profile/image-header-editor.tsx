"use client";

import type { ReactNode } from "react";
import { Camera, ImagePlus, Loader2, Trash2 } from "lucide-react";
import { Notice } from "@/components/ui/notice";
import { ProfileBanner } from "@/components/profile/profile-banner";
import { useProfileImage } from "@/components/profile/use-profile-image";
import { IMAGE_KINDS, type ImageKind } from "@/lib/profile-images";
import { cn } from "@/lib/utils";

interface ImageHeaderEditorProps {
  bannerKind: Extract<ImageKind, "banner" | "business_banner" | "shop_hero">;
  bannerUrl: string | null;
  pictureKind: Extract<ImageKind, "avatar" | "business_logo" | "shop_logo">;
  pictureUrl: string | null;
  /** Draws the current picture (or its stand-in), about 80px across. */
  picture: ReactNode;
  onChange: (kind: ImageKind, url: string | null) => void;
  className?: string;
}

const ROUND_BUTTON =
  "flex h-8 w-8 items-center justify-center rounded-full bg-brand-orange text-accent-fg shadow-pop transition-colors hover:bg-brand-orange/90 disabled:opacity-60";

/**
 * A banner with the photo or logo overlapping its bottom edge, the way other
 * people see it, with buttons to change or remove each.
 */
export function ImageHeaderEditor({
  bannerKind, bannerUrl, pictureKind, pictureUrl, picture, onChange, className,
}: ImageHeaderEditorProps) {
  const banner = useProfileImage(bannerKind, (url) => onChange(bannerKind, url));
  const photo = useProfileImage(pictureKind, (url) => onChange(pictureKind, url));
  const bannerLabel = IMAGE_KINDS[bannerKind].label;
  const pictureLabel = IMAGE_KINDS[pictureKind].label;
  const error = banner.error ?? photo.error;

  return (
    <div className={className}>
      <div className="relative">
        <ProfileBanner url={bannerUrl} className="rounded-card" />
        <div className="absolute right-2 top-2 flex gap-2">
          {bannerUrl && (
            <button
              type="button"
              onClick={() => void banner.remove()}
              disabled={banner.busy}
              aria-label={`Remove ${bannerLabel}`}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80 disabled:opacity-60"
            >
              <Trash2 aria-hidden="true" className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            onClick={banner.choose}
            disabled={banner.busy}
            className="flex h-8 items-center gap-1.5 rounded-full bg-black/60 px-3 text-xs font-semibold text-white hover:bg-black/80 disabled:opacity-60"
          >
            {banner.busy
              ? <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
              : <ImagePlus aria-hidden="true" className="h-3.5 w-3.5" />}
            {bannerUrl ? `Change ${bannerLabel}` : `Add ${bannerLabel}`}
          </button>
        </div>
      </div>

      <div className="relative -mt-10 ml-4 flex w-fit items-end gap-2">
        <div className={cn("bg-card ring-4 ring-card", IMAGE_KINDS[pictureKind].round ? "rounded-full" : "rounded-xl")}>
          {picture}
        </div>
        <div className="mb-0.5 flex gap-1.5">
          <button
            type="button"
            onClick={photo.choose}
            disabled={photo.busy}
            aria-label={pictureUrl ? `Change ${pictureLabel}` : `Add ${pictureLabel}`}
            className={ROUND_BUTTON}
          >
            {photo.busy
              ? <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
              : <Camera aria-hidden="true" className="h-4 w-4" />}
          </button>
          {pictureUrl && (
            <button
              type="button"
              onClick={() => void photo.remove()}
              disabled={photo.busy}
              aria-label={`Remove ${pictureLabel}`}
              className={cn(ROUND_BUTTON, "bg-surface-hover text-fg-muted hover:bg-surface-hover/80")}
            >
              <Trash2 aria-hidden="true" className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {error && <Notice tone="danger" className="mt-3">{error}</Notice>}
      {banner.elements}
      {photo.elements}
    </div>
  );
}
