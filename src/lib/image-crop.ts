import { IMAGE_KINDS, outputSize, type ImageKind } from "@/lib/profile-images";

/** A rectangle of the original image, in its own pixels. */
export interface CropArea {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * How big to save the crop: the kind's full size, or smaller when the member
 * picked a small part of a small photo, so nothing is blown up and blurred.
 */
export function savedSize(kind: ImageKind, area: CropArea): { width: number; height: number } {
  const full = outputSize(kind);
  const width = Math.max(1, Math.min(full.width, Math.round(area.width)));
  return { width, height: Math.max(1, Math.round(width / IMAGE_KINDS[kind].aspect)) };
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("This file couldn't be opened as an image."));
    image.src = src;
  });
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/**
 * Draws the chosen part of the image at its saved size. Redrawing also leaves
 * behind the photo's hidden details, such as where it was taken.
 */
export async function cropImage(src: string, area: CropArea, kind: ImageKind): Promise<Blob> {
  return drawToBlob(await loadImage(src), area, savedSize(kind, area));
}

/** Redraws part of an image at the given size, as WebP where the browser can. */
export async function drawToBlob(
  image: HTMLImageElement, area: CropArea, { width, height }: { width: number; height: number },
): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Your browser couldn't prepare this image.");
  context.imageSmoothingQuality = "high";
  context.drawImage(image, area.x, area.y, area.width, area.height, 0, 0, width, height);

  // Browsers that can't make WebP quietly make a PNG instead, which is far
  // larger for a photo, so fall back to JPEG.
  const webp = await toBlob(canvas, "image/webp", 0.88);
  if (webp && webp.type === "image/webp") return webp;
  // JPEG has no see-through, and would turn it black.
  context.globalCompositeOperation = "destination-over";
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);
  const jpeg = await toBlob(canvas, "image/jpeg", 0.9);
  if (!jpeg) throw new Error("Your browser couldn't prepare this image.");
  return jpeg;
}
