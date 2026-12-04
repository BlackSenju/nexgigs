/**
 * The pictures members upload for their profile, business and shop: what
 * shape each one is cropped to, how big it is saved, and which links the app
 * will show. Shared by the browser (cropping) and the server (saving).
 */

export const IMAGE_KINDS = {
  avatar: { aspect: 1, width: 512, round: true, label: "profile photo" },
  banner: { aspect: 3, width: 1500, round: false, label: "banner" },
  business_logo: { aspect: 1, width: 512, round: false, label: "business logo" },
  business_banner: { aspect: 3, width: 1500, round: false, label: "business banner" },
  shop_logo: { aspect: 1, width: 512, round: false, label: "shop logo" },
  shop_hero: { aspect: 3, width: 1500, round: false, label: "shop banner" },
  // One of several in the shop's Photos section, shown as square tiles.
  shop_photo: { aspect: 1, width: 1080, round: false, label: "shop photo" },
} as const;

export type ImageKind = keyof typeof IMAGE_KINDS;

/** Kinds where a member has exactly one picture, replaced by each upload. */
export type SingleImageKind = Exclude<ImageKind, "shop_photo">;

export function isSingleImageKind(value: unknown): value is SingleImageKind {
  return isImageKind(value) && value !== "shop_photo";
}

/** How many photos a shop's gallery holds. The database enforces it too. */
export const MAX_SHOP_PHOTOS = 12;

export function isImageKind(value: unknown): value is ImageKind {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(IMAGE_KINDS, value);
}

/** The image types the avatars bucket accepts, and the file ending each is saved with. */
export const IMAGE_TYPES: Readonly<Record<string, string>> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

/** The avatars bucket's own limit. */
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/** A file a member picks may be larger: it is shrunk in the browser before upload. */
export const MAX_PICKED_BYTES = 20 * 1024 * 1024;

/** The saved width and height in pixels for a kind of image. */
export function outputSize(kind: ImageKind): { width: number; height: number } {
  const { aspect, width } = IMAGE_KINDS[kind];
  return { width, height: Math.round(width / aspect) };
}

/**
 * The link if it is a file in this app's public storage, otherwise null, so a
 * banner never makes a visitor's browser fetch from somebody else's server.
 */
export function hostedImage(
  url: string | null | undefined,
  base: string | undefined = process.env.NEXT_PUBLIC_SUPABASE_URL,
): string | null {
  if (!url || !base) return null;
  const prefix = `${base.replace(/\/+$/, "")}/storage/v1/object/public/`;
  return url.startsWith(prefix) && !url.slice(prefix.length).includes("..") ? url : null;
}
