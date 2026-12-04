"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { logAuditEvent } from "@/lib/audit";
import { safeError } from "@/lib/safe-error";
import {
  IMAGE_KINDS, IMAGE_TYPES, MAX_IMAGE_BYTES, MAX_SHOP_PHOTOS,
  isSingleImageKind, type ImageKind, type SingleImageKind,
} from "@/lib/profile-images";

const BUCKET = "avatars";
const UPLOAD_FAILED = "The upload didn't go through. Please try again.";
const NO_SHOP = "Set up your shop before adding its pictures.";

type Supabase = ReturnType<typeof createClient>;
type Result = { url: string | null; error?: undefined } | { url?: undefined; error: string };
type GalleryResult = { photos: string[]; error?: undefined } | { photos?: undefined; error: string };

const isShopImage = (kind: SingleImageKind): kind is "shop_hero" | "shop_logo" =>
  kind === "shop_hero" || kind === "shop_logo";

/** The profile column each of the member's own pictures is saved in. */
function profilePatch(kind: Exclude<SingleImageKind, "shop_hero" | "shop_logo">, url: string | null) {
  switch (kind) {
    case "avatar": return { avatar_url: url };
    case "banner": return { banner_url: url };
    case "business_logo": return { business_logo_url: url };
    case "business_banner": return { business_banner_url: url };
  }
}

/** Saves the link, and returns the row it was saved on (none means there was nowhere to put it). */
async function save(supabase: Supabase, userId: string, kind: SingleImageKind, url: string | null) {
  if (isShopImage(kind)) {
    const patch = kind === "shop_hero"
      ? { hero_image_url: url }
      : url ? { logo_kind: "image" as const, logo_value: url } : { logo_kind: "icon" as const, logo_value: null };
    return supabase.from("nexgigs_storefronts").update(patch).eq("user_id", userId).select("id").maybeSingle();
  }
  return supabase.from("nexgigs_profiles").update(profilePatch(kind, url)).eq("id", userId).select("id").maybeSingle();
}

/** Deletes files from the member's folder. A file left behind only costs storage, so a failure is logged. */
async function removeFiles(supabase: Supabase, paths: string[]) {
  if (paths.length === 0) return;
  const { error } = await supabase.storage.from(BUCKET).remove(paths);
  if (error) safeError("profileImages.remove", error, "");
}

/**
 * Deletes this member's earlier files of one kind, keeping `keep`. Each
 * upload gets a new file name so nobody is shown a stale copy from a cache.
 */
async function removeOldFiles(supabase: Supabase, userId: string, kind: SingleImageKind, keep?: string) {
  const { data, error } = await supabase.storage.from(BUCKET).list(userId, { limit: 100, search: kind });
  if (error) {
    safeError("profileImages.list", error, "");
    return;
  }
  // Earlier photos were saved as avatar.<ending>.
  const isOld = (name: string) =>
    name !== keep && (name.startsWith(`${kind}-`) || (kind === "avatar" && /^avatar\.\w+$/.test(name)));
  await removeFiles(supabase, (data ?? []).map((file) => file.name).filter(isOld).map((name) => `${userId}/${name}`));
}

function refresh(kind: ImageKind, userId: string) {
  revalidatePath(`/profile/${userId}`);
  if (kind.startsWith("business_")) revalidatePath(`/business/${userId}`);
  if (kind.startsWith("shop_")) revalidatePath("/store/[slug]", "page");
}

/** The picked file, if it is an image the bucket takes. */
function readImage(formData: FormData): { file: Blob; ending: string; error?: undefined } | { error: string } {
  const file = formData.get("file");
  if (!(file instanceof Blob) || file.size === 0) return { error: "Choose an image to upload." };
  const ending = IMAGE_TYPES[file.type];
  if (!ending) return { error: "Use a JPEG, PNG, WebP or GIF image." };
  if (file.size > MAX_IMAGE_BYTES) return { error: "That image is too large. Use one under 5 MB." };
  return { file, ending };
}

/** Puts the file in the member's own folder under a new name, and returns its public link. */
async function storeFile(supabase: Supabase, userId: string, kind: ImageKind, file: Blob, ending: string) {
  const name = `${kind}-${Date.now()}.${ending}`;
  const path = `${userId}/${name}`;
  const { error } = await supabase.storage
    .from(BUCKET)
    .upload(path, file, { contentType: file.type, cacheControl: "31536000", upsert: false });
  if (error) return { error: safeError("profileImages.upload", error, UPLOAD_FAILED) };
  return { name, path, url: supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl };
}

/**
 * Saves a cropped picture to the member's own folder and puts it on their
 * profile, business page or shop. The browser has already cropped and shrunk
 * it, which also drops the photo's hidden location data.
 */
export async function uploadProfileImage(formData: FormData): Promise<Result> {
  const kind = formData.get("kind");
  if (!isSingleImageKind(kind)) return { error: "Choose which picture this is." };
  const image = readImage(formData);
  if (image.error !== undefined) return { error: image.error };

  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Sign in to change your pictures." };

  const stored = await storeFile(supabase, user.id, kind, image.file, image.ending);
  if (stored.error !== undefined) return { error: stored.error };

  const { data: saved, error: saveError } = await save(supabase, user.id, kind, stored.url);
  if (saveError || !saved) {
    await removeFiles(supabase, [stored.path]);
    if (!saveError) return { error: isShopImage(kind) ? NO_SHOP : UPLOAD_FAILED };
    return { error: safeError("profileImages.save", saveError, UPLOAD_FAILED) };
  }

  await removeOldFiles(supabase, user.id, kind, stored.name);
  await logAuditEvent(user.id, "profile.updated", kind, user.id);
  refresh(kind, user.id);
  return { url: stored.url };
}

/** Takes a picture off the profile, business page or shop, and deletes its file. */
export async function removeProfileImage(kind: ImageKind): Promise<Result> {
  if (!isSingleImageKind(kind)) return { error: "Choose which picture this is." };
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Sign in to change your pictures." };

  const { error } = await save(supabase, user.id, kind, null);
  if (error) {
    return { error: safeError("profileImages.clear", error, `We couldn't remove your ${IMAGE_KINDS[kind].label}. Please try again.`) };
  }
  await removeOldFiles(supabase, user.id, kind);
  await logAuditEvent(user.id, "profile.updated", kind, user.id);
  refresh(kind, user.id);
  return { url: null };
}

// ── The shop's photo gallery: several photos, added and removed one at a time ──

async function readGallery(supabase: Supabase, userId: string) {
  return supabase.from("nexgigs_storefronts").select("photo_gallery").eq("user_id", userId).maybeSingle();
}

async function saveGallery(supabase: Supabase, userId: string, photos: string[]) {
  return supabase
    .from("nexgigs_storefronts")
    .update({ photo_gallery: photos.length > 0 ? photos : null })
    .eq("user_id", userId)
    .select("id")
    .maybeSingle();
}

/** Adds a cropped photo to the end of the member's shop gallery. */
export async function addShopPhoto(formData: FormData): Promise<Result> {
  const image = readImage(formData);
  if (image.error !== undefined) return { error: image.error };

  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Sign in to change your pictures." };

  const { data: shop, error: readError } = await readGallery(supabase, user.id);
  if (readError) return { error: safeError("shopPhotos.read", readError, UPLOAD_FAILED) };
  if (!shop) return { error: NO_SHOP };
  const photos = shop.photo_gallery ?? [];
  if (photos.length >= MAX_SHOP_PHOTOS) {
    return { error: `Your shop can show up to ${MAX_SHOP_PHOTOS} photos. Remove one to add another.` };
  }

  const stored = await storeFile(supabase, user.id, "shop_photo", image.file, image.ending);
  if (stored.error !== undefined) return { error: stored.error };

  const { data: saved, error: saveError } = await saveGallery(supabase, user.id, [...photos, stored.url]);
  if (saveError || !saved) {
    await removeFiles(supabase, [stored.path]);
    return { error: saveError ? safeError("shopPhotos.save", saveError, UPLOAD_FAILED) : NO_SHOP };
  }

  await logAuditEvent(user.id, "profile.updated", "shop_photo", user.id);
  refresh("shop_photo", user.id);
  return { url: stored.url };
}

/**
 * Takes one photo out of the member's shop gallery. A photo they uploaded is
 * deleted too; an old pasted link only leaves the gallery.
 */
export async function removeShopPhoto(url: string): Promise<GalleryResult> {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Sign in to change your pictures." };

  const removeFailed = "We couldn't remove that photo. Please try again.";
  const { data: shop, error: readError } = await readGallery(supabase, user.id);
  if (readError) return { error: safeError("shopPhotos.read", readError, removeFailed) };
  const photos = shop?.photo_gallery ?? [];
  if (typeof url !== "string" || !photos.includes(url)) {
    return { error: "That photo is already gone. Refresh to see your shop." };
  }

  const remaining = photos.filter((photo) => photo !== url);
  const { error } = await saveGallery(supabase, user.id, remaining);
  if (error) return { error: safeError("shopPhotos.remove", error, removeFailed) };

  // Only a file in the member's own folder is deleted, never one a link merely points at.
  const folder = supabase.storage.from(BUCKET).getPublicUrl(`${user.id}/`).data.publicUrl;
  const name = url.startsWith(folder) ? url.slice(folder.length) : "";
  if (/^shop_photo-\d+\.\w+$/.test(name)) await removeFiles(supabase, [`${user.id}/${name}`]);

  await logAuditEvent(user.id, "profile.updated", "shop_photo", user.id);
  refresh("shop_photo", user.id);
  return { photos: remaining };
}
