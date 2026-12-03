"use client";

import { useState } from "react";
import { ImagePlus, Loader2, Trash2 } from "lucide-react";
import { Notice } from "@/components/ui/notice";
import { useProfileImage } from "@/components/profile/use-profile-image";
import { addShopPhoto, removeShopPhoto } from "@/lib/actions/profile-images";
import { MAX_SHOP_PHOTOS } from "@/lib/profile-images";

const BUTTON =
  "inline-flex items-center gap-1.5 rounded-lg bg-zinc-800 px-3 py-1.5 text-sm text-foreground ring-1 ring-zinc-700 hover:bg-zinc-700 disabled:opacity-60";

interface FieldProps {
  url: string | null;
  /** The new link, or null once removed. It is already saved when this runs. */
  onChange: (url: string | null) => void;
}

function Buttons({ hasImage, busy, noun, choose, remove }: {
  hasImage: boolean; busy: boolean; noun: string; choose: () => void; remove: () => Promise<void>;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      <button type="button" onClick={choose} disabled={busy} className={BUTTON}>
        {busy ? <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" /> : <ImagePlus aria-hidden="true" className="h-4 w-4" />}
        {hasImage ? `Change ${noun}` : `Upload ${noun}`}
      </button>
      {hasImage && (
        <button type="button" onClick={() => void remove()} disabled={busy} className={BUTTON}>
          <Trash2 aria-hidden="true" className="h-4 w-4" /> Remove
        </button>
      )}
    </div>
  );
}

/** The wide photo across the top of the shop, cropped to the shape it's shown in. */
export function ShopHeroField({ url, onChange }: FieldProps) {
  const hero = useProfileImage("shop_hero", onChange);
  return (
    <div className="space-y-3">
      <div className="aspect-[3/1] w-full overflow-hidden rounded-lg bg-[color:var(--sf-brand,#27272a)] ring-1 ring-zinc-800">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {url && <img src={url} alt="" className="h-full w-full object-cover" />}
      </div>
      <Buttons hasImage={Boolean(url)} busy={hero.busy} noun="banner" choose={hero.choose} remove={hero.remove} />
      {hero.error && <Notice tone="danger">{hero.error}</Notice>}
      {hero.elements}
    </div>
  );
}

/** The shop's own logo picture, square. */
export function ShopLogoField({ url, onChange }: FieldProps) {
  const logo = useProfileImage("shop_logo", onChange);
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3">
        <div className="h-16 w-16 shrink-0 overflow-hidden rounded-card bg-zinc-800 ring-1 ring-zinc-700">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {url && <img src={url} alt="" className="h-full w-full object-cover" />}
        </div>
        <Buttons hasImage={Boolean(url)} busy={logo.busy} noun="logo" choose={logo.choose} remove={logo.remove} />
      </div>
      {logo.error && <Notice tone="danger">{logo.error}</Notice>}
      {logo.elements}
    </div>
  );
}

/**
 * The shop's Photos section: up to twelve square photos, each added through
 * the crop dialog and saved straight away. `onChange` gets the whole gallery
 * as saved.
 */
export function ShopGalleryField({ photos, onChange }: { photos: string[]; onChange: (photos: string[]) => void }) {
  const [removing, setRemoving] = useState<string | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const add = useProfileImage("shop_photo", (url) => { if (url) onChange([...photos, url]); }, addShopPhoto);
  const full = photos.length >= MAX_SHOP_PHOTOS;
  const busy = add.busy || removing !== null;

  async function remove(url: string) {
    setRemoving(url);
    setRemoveError(null);
    const result = await removeShopPhoto(url);
    setRemoving(null);
    if (result.error !== undefined) { setRemoveError(result.error); return; }
    onChange(result.photos);
  }

  return (
    <div className="space-y-3">
      <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        {photos.map((url, i) => (
          <li key={url} className="relative aspect-square overflow-hidden rounded-lg bg-zinc-800 ring-1 ring-zinc-700">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={url} alt={`Shop photo ${i + 1}`} className="h-full w-full object-cover" />
            <button
              type="button"
              onClick={() => void remove(url)}
              disabled={busy}
              aria-label={`Remove photo ${i + 1}`}
              className="absolute right-1 top-1 rounded-full bg-black/70 p-1.5 text-white hover:bg-black disabled:opacity-60"
            >
              {removing === url
                ? <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
                : <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />}
            </button>
          </li>
        ))}
        {!full && (
          <li className="aspect-square">
            <button
              type="button"
              onClick={add.choose}
              disabled={busy}
              className="flex h-full w-full flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-zinc-700 text-xs text-zinc-400 hover:border-zinc-500 hover:text-foreground disabled:opacity-60"
            >
              {add.busy
                ? <Loader2 aria-hidden="true" className="h-5 w-5 animate-spin" />
                : <ImagePlus aria-hidden="true" className="h-5 w-5" />}
              Add photo
            </button>
          </li>
        )}
      </ul>
      <p className="text-xs text-zinc-500">
        {full ? `That's the most a shop can show. Remove one to add another.` : `${photos.length} of ${MAX_SHOP_PHOTOS} photos`}
      </p>
      {add.error && <Notice tone="danger">{add.error}</Notice>}
      {removeError && <Notice tone="danger">{removeError}</Notice>}
      {add.elements}
    </div>
  );
}
