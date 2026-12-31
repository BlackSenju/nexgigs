/**
 * Takes hidden details (where and when a photo was taken, which phone, the
 * owner's name) out of an uploaded file. The browser already redraws photos,
 * which does the same; this is the server's own check, for anything that
 * skipped it, and the only one for GIFs and videos.
 *
 * Returns a new copy, or null when the bytes aren't really that type of file
 * or are damaged. Callers refuse those.
 */
export function stripMetadata(bytes: Uint8Array, type: string): Uint8Array | null {
  const clean = CLEANERS[type];
  if (!clean) return null;
  try {
    return clean(bytes);
  } catch (error) {
    if (error instanceof Damaged) return null;
    throw error;
  }
}

class Damaged extends Error {}

const text = (bytes: Uint8Array, start: number, length: number) =>
  String.fromCharCode(...Array.from(bytes.subarray(start, start + length)));

function join(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/** `length` bytes from `start`, or a damaged file if they run past the end. */
function take(bytes: Uint8Array, start: number, length: number): Uint8Array {
  if (length < 0 || start + length > bytes.length) throw new Damaged();
  return bytes.subarray(start, start + length);
}

const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

// ── JPEG ────────────────────────────────────────────────────────────────

// Keep JFIF (E0), the colour profile (E2, but not the extra pictures some
// phones store there) and Adobe's colour note (EE). The other application
// parts and comments hold details about the photo.
function keepsJpegPart(marker: number, part: Uint8Array): boolean {
  if (marker === 0xfe) return false;
  if (marker < 0xe0 || marker > 0xef) return true;
  if (marker === 0xe2) return text(part, 4, 11) === "ICC_PROFILE";
  return marker === 0xe0 || marker === 0xee;
}

function jpeg(bytes: Uint8Array): Uint8Array {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new Damaged();
  const parts = [bytes.subarray(0, 2)];
  let at = 2;
  while (at < bytes.length) {
    if (bytes[at] !== 0xff) throw new Damaged();
    const marker = bytes[at + 1];
    if (marker === 0xff) { at += 1; continue; } // padding
    // The picture ends here. Phones can add more files after it.
    if (marker === 0xd9) return join([...parts, take(bytes, at, 2)]);
    const length = view(take(bytes, at + 2, 2)).getUint16(0);
    if (length < 2) throw new Damaged();
    const part = take(bytes, at, 2 + length);
    at += part.length;
    if (keepsJpegPart(marker, part)) parts.push(part);
    if (marker !== 0xda) continue;
    // Picture data runs until the next real marker.
    const start = at;
    while (at < bytes.length && !(bytes[at] === 0xff && bytes[at + 1] !== 0x00 && !(bytes[at + 1] >= 0xd0 && bytes[at + 1] <= 0xd7))) at += 1;
    parts.push(bytes.subarray(start, at));
  }
  throw new Damaged();
}

// ── PNG ─────────────────────────────────────────────────────────────────

const PNG_START = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const PNG_DETAILS = new Set(["eXIf", "tEXt", "zTXt", "iTXt", "tIME"]);

function png(bytes: Uint8Array): Uint8Array {
  if (PNG_START.some((value, i) => bytes[i] !== value)) throw new Damaged();
  const parts = [bytes.subarray(0, 8)];
  let at = 8;
  while (at < bytes.length) {
    const chunk = take(bytes, at, 12 + view(take(bytes, at, 8)).getUint32(0));
    const name = text(chunk, 4, 4);
    if (!PNG_DETAILS.has(name)) parts.push(chunk);
    if (name === "IEND") return join(parts);
    at += chunk.length;
  }
  throw new Damaged();
}

// ── WebP ────────────────────────────────────────────────────────────────

/** The "has EXIF" and "has XMP" notes in a WebP's header chunk. */
const WEBP_DETAIL_FLAGS = 0x08 | 0x04;

function webp(bytes: Uint8Array): Uint8Array {
  if (text(bytes, 0, 4) !== "RIFF" || text(bytes, 8, 4) !== "WEBP") throw new Damaged();
  const end = 8 + view(bytes).getUint32(4, true);
  if (end > bytes.length) throw new Damaged();
  const parts: Uint8Array[] = [];
  let at = 12;
  while (at + 8 <= end) {
    const size = view(bytes).getUint32(at + 4, true);
    const chunk = take(bytes, at, Math.min(8 + size + (size % 2), end - at));
    if (chunk.length < 8 + size) throw new Damaged();
    const name = text(chunk, 0, 4);
    at += chunk.length;
    if (name === "EXIF" || name === "XMP ") continue;
    parts.push(name === "VP8X" ? chunk.map((value, i) => (i === 8 ? value & ~WEBP_DETAIL_FLAGS : value)) : chunk);
  }
  if (parts.length === 0) throw new Damaged();
  const body = join(parts);
  const head = bytes.slice(0, 12);
  view(head).setUint32(4, body.length + 4, true);
  return join([head, body]);
}

// ── GIF ─────────────────────────────────────────────────────────────────

/** The one application note a GIF needs: how many times to loop. */
const GIF_LOOP = new Set(["NETSCAPE2.0", "ANIMEXTS1.0"]);

/** The position after a run of GIF sub-blocks. */
function afterBlocks(bytes: Uint8Array, start: number): number {
  let at = start;
  for (;;) {
    const size = take(bytes, at, 1)[0];
    at += 1 + size;
    if (size === 0) return at;
  }
}

const colourTable = (flags: number) => (flags & 0x80 ? 3 * 2 ** ((flags & 0x07) + 1) : 0);

function gif(bytes: Uint8Array): Uint8Array {
  if (!/^GIF8[79]a$/.test(text(bytes, 0, 6))) throw new Damaged();
  let at = 13 + colourTable(take(bytes, 0, 13)[10]);
  const parts = [take(bytes, 0, at)];
  while (at < bytes.length) {
    const start = at;
    if (bytes[at] === 0x3b) return join([...parts, take(bytes, at, 1)]);
    if (bytes[at] === 0x2c) {
      at = afterBlocks(bytes, at + 10 + colourTable(take(bytes, at, 10)[9]) + 1);
      parts.push(take(bytes, start, at - start));
    } else if (bytes[at] === 0x21) {
      const label = bytes[at + 1];
      at = afterBlocks(bytes, at + 2);
      const block = take(bytes, start, at - start);
      const isDetail = label === 0xfe || (label === 0xff && !GIF_LOOP.has(text(block, 3, 11)));
      if (!isDetail) parts.push(block);
    } else {
      throw new Damaged();
    }
  }
  throw new Damaged();
}

// ── MP4 and MOV ─────────────────────────────────────────────────────────

/** Boxes that only hold other boxes and can have details inside them. */
const BOX_PARENTS = new Set(["moov", "trak"]);
/** Real files go two deep (moov, then trak). A crafted one could nest until the server runs out of stack. */
const MAX_BOX_DEPTH = 4;
/** Boxes of details: place, phone, title. */
const BOX_DETAILS = new Set(["udta", "meta", "uuid"]);

/**
 * Blanks detail boxes where they are instead of removing them, because the
 * file points at its sound and pictures by position.
 */
function blankBoxes(out: Uint8Array, start: number, end: number, depth = 0): Set<string> {
  if (depth > MAX_BOX_DEPTH) throw new Damaged();
  const seen = new Set<string>();
  let at = start;
  while (at < end) {
    const short = view(take(out, at, 8)).getUint32(0);
    const name = text(out, at + 4, 4);
    const header = short === 1 ? 16 : 8;
    const size = short === 0 ? end - at : short === 1 ? Number(view(take(out, at, 16)).getBigUint64(8)) : short;
    if (size < header || at + size > end) throw new Damaged();
    seen.add(name);
    if (BOX_DETAILS.has(name)) {
      out.set([0x66, 0x72, 0x65, 0x65], at + 4); // "free", which players skip
      out.fill(0, at + header, at + size);
    } else if (BOX_PARENTS.has(name)) {
      blankBoxes(out, at + header, at + size, depth + 1);
    }
    at += size;
  }
  return seen;
}

function video(bytes: Uint8Array): Uint8Array {
  const out = bytes.slice();
  if (!blankBoxes(out, 0, out.length).has("moov")) throw new Damaged();
  return out;
}

const CLEANERS: Readonly<Record<string, (bytes: Uint8Array) => Uint8Array>> = {
  "image/jpeg": jpeg,
  "image/png": png,
  "image/webp": webp,
  "image/gif": gif,
  "video/mp4": video,
  "video/quicktime": video,
};
