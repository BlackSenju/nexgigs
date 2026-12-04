"use client";

import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { ImageCropDialog } from "@/components/profile/image-crop-dialog";
import { removeProfileImage, uploadProfileImage } from "@/lib/actions/profile-images";
import { cropImage, type CropArea } from "@/lib/image-crop";
import { IMAGE_KINDS, IMAGE_TYPES, MAX_PICKED_BYTES, type ImageKind } from "@/lib/profile-images";

const ACCEPT = Object.keys(IMAGE_TYPES).join(",");

/**
 * Pick, crop and upload one kind of picture. Render `elements` once; call
 * `choose()` from any button. `onSaved` gets the new link, or null after
 * `remove()`. `upload` is the action that saves the cropped file: the shop
 * gallery passes its own, which adds a photo instead of replacing one.
 */
export function useProfileImage(
  kind: ImageKind,
  onSaved: (url: string | null) => void,
  upload: typeof uploadProfileImage = uploadProfileImage,
) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [source, setSource] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Let go of the picked file when the dialog closes or the page goes away.
  useEffect(() => () => { if (source) URL.revokeObjectURL(source); }, [source]);

  function choose() {
    setError(null);
    inputRef.current?.click();
  }

  function pick(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = ""; // so picking the same file again still opens it
    if (!file) return;
    if (!IMAGE_TYPES[file.type]) { setError("Use a JPEG, PNG, WebP or GIF image."); return; }
    if (file.size > MAX_PICKED_BYTES) { setError("That image is too large. Use one under 20 MB."); return; }
    setError(null);
    setSource(URL.createObjectURL(file));
  }

  async function save(area: CropArea) {
    if (!source) return;
    setBusy(true);
    setError(null);
    try {
      const cropped = await cropImage(source, area, kind);
      const form = new FormData();
      form.append("kind", kind);
      form.append("file", cropped, `${kind}.${IMAGE_TYPES[cropped.type] ?? "jpg"}`);
      const result = await upload(form);
      if (result.error !== undefined) { setError(result.error); return; }
      onSaved(result.url);
      setSource(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : `We couldn't save your ${IMAGE_KINDS[kind].label}. Please try again.`);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    setError(null);
    const result = await removeProfileImage(kind);
    setBusy(false);
    if (result.error !== undefined) { setError(result.error); return; }
    onSaved(null);
  }

  const elements = (
    <>
      <input ref={inputRef} type="file" accept={ACCEPT} className="hidden" onChange={pick} />
      <ImageCropDialog
        src={source}
        kind={kind}
        busy={busy}
        error={source ? error : null}
        onCancel={() => { setSource(null); setError(null); }}
        onSave={save}
      />
    </>
  );

  // While the dialog is open its own copy of the error is shown instead.
  return { choose, remove, busy, error: source ? null : error, elements };
}
