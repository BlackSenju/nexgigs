"use client";

import { ImagePlus, Loader2, Trash2 } from "lucide-react";
import { Notice } from "@/components/ui/notice";
import { useProfileImage } from "@/components/profile/use-profile-image";

const BUTTON =
  "inline-flex items-center gap-1.5 rounded-lg bg-zinc-800 px-3 py-1.5 text-sm text-white ring-1 ring-zinc-700 hover:bg-zinc-700 disabled:opacity-60";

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
