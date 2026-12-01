"use client";

import { useState } from "react";
import { ImageOff } from "lucide-react";
import { cn } from "@/lib/utils";

interface GalleryProps {
  title: string;
  /** Photo URLs, cover first. Duplicates and blanks are ignored. */
  images: (string | null | undefined)[];
  /** Shown in place of a photo when the listing has none. */
  emptyLabel: string;
}

/** The listing's photos: one large image and, when there are more, thumbnails to switch between. */
export function Gallery({ title, images, emptyLabel }: GalleryProps) {
  const photos = Array.from(new Set(images.filter((url): url is string => Boolean(url))));
  const [active, setActive] = useState(0);
  const current = photos[Math.min(active, photos.length - 1)];

  if (!current) {
    return (
      <div className="grid aspect-[4/3] place-items-center rounded-card border border-line bg-card text-fg-subtle">
        <div className="flex flex-col items-center gap-2">
          <ImageOff aria-hidden="true" className="h-8 w-8" />
          <span className="text-sm">{emptyLabel} · no photo yet</span>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="overflow-hidden rounded-card border border-line bg-card">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={current} alt={title} className="aspect-[4/3] w-full object-cover" />
      </div>
      {photos.length > 1 && (
        <ul className="scrollbar-none -my-1 flex gap-2 overflow-x-auto py-1" aria-label="More photos">
          {photos.map((url, index) => (
            <li key={url} className="shrink-0">
              <button
                type="button"
                aria-label={`Photo ${index + 1} of ${photos.length}`}
                aria-pressed={index === active}
                onClick={() => setActive(index)}
                className={cn(
                  "block h-16 w-16 overflow-hidden rounded-control border-2 transition-colors focus-visible:outline-offset-0 sm:h-20 sm:w-20",
                  index === active ? "border-foreground" : "border-transparent opacity-70 hover:opacity-100",
                )}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={url} alt="" loading="lazy" className="h-full w-full object-cover" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
