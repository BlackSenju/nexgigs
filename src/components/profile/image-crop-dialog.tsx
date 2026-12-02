"use client";

import { useEffect, useId, useRef, useState } from "react";
import Cropper, { type Area } from "react-easy-crop";
import { Loader2, ZoomIn, ZoomOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { IMAGE_KINDS, type ImageKind } from "@/lib/profile-images";
import type { CropArea } from "@/lib/image-crop";

interface ImageCropDialogProps {
  /** The picked file as an object URL; null keeps the dialog closed. */
  src: string | null;
  kind: ImageKind;
  busy: boolean;
  error: string | null;
  onCancel: () => void;
  onSave: (area: CropArea) => void;
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 4;

/** Drag and zoom a picked image until it sits right in its frame, then save. */
export function ImageCropDialog({ src, kind, busy, error, onCancel, onSave }: ImageCropDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [area, setArea] = useState<Area | null>(null);
  const { aspect, round, label } = IMAGE_KINDS[kind];

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (src && !dialog.open) {
      setCrop({ x: 0, y: 0 });
      setZoom(1);
      setArea(null);
      dialog.showModal();
    }
    if (!src && dialog.open) dialog.close();
  }, [src]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); if (!busy) onCancel(); }}
      className="m-auto w-[min(40rem,calc(100vw-1.5rem))] rounded-card border border-line bg-surface-raised p-0 text-foreground shadow-pop backdrop:bg-black/70"
    >
      <div className="p-5">
        <h2 id={titleId} className="text-lg font-semibold">Fit your {label}</h2>
        <p className="mt-1 text-sm text-fg-muted">Drag to move it. Zoom to fill the frame.</p>

        <div className={`relative mt-4 w-full overflow-hidden rounded-lg bg-black ${aspect > 1 ? "h-56 sm:h-72" : "h-72 sm:h-80"}`}>
          {src && (
            <Cropper
              image={src}
              crop={crop}
              zoom={zoom}
              minZoom={MIN_ZOOM}
              maxZoom={MAX_ZOOM}
              aspect={aspect}
              cropShape={round ? "round" : "rect"}
              showGrid={false}
              onCropChange={setCrop}
              onZoomChange={setZoom}
              onCropComplete={(_, pixels) => setArea(pixels)}
            />
          )}
        </div>

        <label className="mt-4 flex items-center gap-3 text-fg-muted">
          <ZoomOut aria-hidden="true" className="h-4 w-4 shrink-0" />
          <span className="sr-only">Zoom</span>
          <input
            type="range"
            min={MIN_ZOOM}
            max={MAX_ZOOM}
            step={0.05}
            value={zoom}
            onChange={(event) => setZoom(Number(event.target.value))}
            className="w-full accent-brand-orange"
          />
          <ZoomIn aria-hidden="true" className="h-4 w-4 shrink-0" />
        </label>

        {error && <Notice tone="danger" className="mt-4">{error}</Notice>}

        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>Cancel</Button>
          <Button
            type="button"
            aria-disabled={busy || !area}
            aria-busy={busy}
            onClick={() => { if (!busy && area) onSave(area); }}
          >
            {busy && <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />}
            {busy ? "Saving…" : "Save"}
          </Button>
        </div>
      </div>
    </dialog>
  );
}
