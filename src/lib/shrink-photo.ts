import { MAX_PICKED_BYTES } from "@/lib/profile-images";
import { MAX_UPLOAD_BYTES, isPhotoType } from "@/lib/upload-limits";
import { drawToBlob, loadImage } from "@/lib/image-crop";

/** Longest side of a saved listing or portfolio photo, in pixels. Sharp on a phone or a laptop. */
export const MAX_PHOTO_SIDE = 1600;

/** A reason a photo can't be used, in words to show the member. */
export class PhotoProblem extends Error {}

/** The size to save at: the same shape, no side over `max`, and never blown up. */
export function fitWithin(width: number, height: number, max = MAX_PHOTO_SIDE): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

const nameFor = (file: File, type: string) =>
  `${file.name.replace(/\.[^.]*$/, "") || "photo"}.${type === "image/webp" ? "webp" : "jpg"}`;

/**
 * A copy of a picked photo that is small enough to upload. Redrawing it also
 * leaves behind its hidden details, such as where it was taken. Small GIFs
 * are kept as they are so they still move; the server cleans those.
 */
export async function shrinkPhoto(file: File): Promise<File> {
  if (!isPhotoType(file.type)) throw new PhotoProblem("Use a JPEG, PNG, WebP or GIF image.");
  if (file.size > MAX_PICKED_BYTES) throw new PhotoProblem("That image is too large. Use one under 20 MB.");
  if (file.type === "image/gif" && file.size <= MAX_UPLOAD_BYTES) return file;

  const source = URL.createObjectURL(file);
  try {
    const image = await loadImage(source).catch(() => {
      throw new PhotoProblem("We couldn't open that image. Try another one.");
    });
    const area = { x: 0, y: 0, width: image.naturalWidth, height: image.naturalHeight };
    const blob = await drawToBlob(image, area, fitWithin(area.width, area.height));
    if (blob.size > MAX_UPLOAD_BYTES) throw new PhotoProblem("That image is too large. Try a smaller one.");
    return new File([blob], nameFor(file, blob.type), { type: blob.type });
  } finally {
    URL.revokeObjectURL(source);
  }
}
