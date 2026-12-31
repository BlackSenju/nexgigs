import type { SelectedImage } from "./sell-config";

type Upload = (form: FormData) => Promise<{ imageUrl?: string; error?: string }>;

const NO_ANSWER = "We couldn't reach NexGigs.";

/**
 * Uploads each photo that isn't up yet, in order, and stops at the first one
 * that fails so a listing never goes live missing a photo without the seller
 * knowing. The photos that did upload keep their link, so trying again
 * carries on from there.
 */
export async function uploadPhotos(
  images: readonly SelectedImage[],
  upload: Upload,
): Promise<{ images: SelectedImage[]; error?: string }> {
  const done: SelectedImage[] = [];
  for (let index = 0; index < images.length; index += 1) {
    const image = images[index];
    if (image.url) {
      done.push(image);
      continue;
    }
    const form = new FormData();
    form.append("file", image.file);
    const result = await upload(form).catch((error: unknown) => {
      console.error("Photo upload failed", error);
      return { imageUrl: undefined, error: NO_ANSWER };
    });
    if (!result.imageUrl) {
      return {
        images: [...done, ...images.slice(index)],
        error: `Photo ${index + 1} didn't upload, so your listing isn't live yet. ${result.error ?? NO_ANSWER} Try again, or go back and remove that photo.`,
      };
    }
    done.push({ ...image, url: result.imageUrl });
  }
  return { images: done };
}
