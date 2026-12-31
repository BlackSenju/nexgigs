// Shrinks a member's photo in the browser before it goes along with a draft
// request. The AI only needs to see what the item is, so a small JPEG is
// enough, and a small one costs less and uploads fast on a phone.

const MAX_SIDE = 1024;
const QUALITY = 0.8;
const JPEG_PREFIX = "data:image/jpeg;base64,";

/** The photo as a small JPEG in base64 (no "data:" prefix), or null when the browser can't read it. */
export async function photoForDraft(file: File): Promise<string | null> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) return null;
    // JPEG has no see-through, so a cut-out photo gets a white background, not a black one.
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    // A browser that can't write JPEG answers with a PNG instead, which the server won't take.
    const dataUrl = canvas.toDataURL("image/jpeg", QUALITY);
    return dataUrl.startsWith(JPEG_PREFIX) ? dataUrl.slice(JPEG_PREFIX.length) : null;
  } catch {
    return null;
  }
}
