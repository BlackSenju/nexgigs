"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { logAuditEvent } from "@/lib/audit";
import { safeError } from "@/lib/safe-error";
import { IMAGE_KINDS, IMAGE_TYPES, MAX_IMAGE_BYTES, isImageKind, type ImageKind } from "@/lib/profile-images";

const BUCKET = "avatars";
const UPLOAD_FAILED = "The upload didn't go through. Please try again.";

type Supabase = ReturnType<typeof createClient>;
type Result = { url: string | null; error?: undefined } | { url?: undefined; error: string };

const isShopImage = (kind: ImageKind): kind is "shop_hero" | "shop_logo" =>
  kind === "shop_hero" || kind === "shop_logo";

/** The profile column each of the member's own pictures is saved in. */
function profilePatch(kind: Exclude<ImageKind, "shop_hero" | "shop_logo">, url: string | null) {
  switch (kind) {
    case "avatar": return { avatar_url: url };
    case "banner": return { banner_url: url };
    case "business_logo": return { business_logo_url: url };
    case "business_banner": return { business_banner_url: url };
  }
}

/** Saves the link, and returns the row it was saved on (none means there was nowhere to put it). */
async function save(supabase: Supabase, userId: string, kind: ImageKind, url: string | null) {
  if (isShopImage(kind)) {
    const patch = kind === "shop_hero"
      ? { hero_image_url: url }
      : url ? { logo_kind: "image" as const, logo_value: url } : { logo_kind: "icon" as const, logo_value: null };
    return supabase.from("nexgigs_storefronts").update(patch).eq("user_id", userId).select("id").maybeSingle();
  }
  return supabase.from("nexgigs_profiles").update(profilePatch(kind, url)).eq("id", userId).select("id").maybeSingle();
}

/**
 * Deletes this member's earlier files of one kind, keeping `keep`. Each
 * upload gets a new file name so nobody is shown a stale copy from a cache.
 * A file left behind costs a little storage and nothing else, so a failure
 * here is logged rather than shown.
 */
async function removeOldFiles(supabase: Supabase, userId: string, kind: ImageKind, keep?: string) {
  const { data, error } = await supabase.storage.from(BUCKET).list(userId, { limit: 100, search: kind });
  if (error) {
    safeError("profileImages.list", error, "");
    return;
  }
  // Earlier photos were saved as avatar.<ending>.
  const isOld = (name: string) =>
    name !== keep && (name.startsWith(`${kind}-`) || (kind === "avatar" && /^avatar\.\w+$/.test(name)));
  const old = (data ?? []).map((file) => file.name).filter(isOld).map((name) => `${userId}/${name}`);
  if (old.length === 0) return;
  const { error: removeError } = await supabase.storage.from(BUCKET).remove(old);
  if (removeError) safeError("profileImages.remove", removeError, "");
}

function refresh(kind: ImageKind, userId: string) {
  revalidatePath(`/profile/${userId}`);
  if (kind.startsWith("business_")) revalidatePath(`/business/${userId}`);
  if (kind.startsWith("shop_")) revalidatePath("/store/[slug]", "page");
}

/**
 * Saves a cropped picture to the member's own folder and puts it on their
 * profile, business page or shop. The browser has already cropped and shrunk
 * it, which also drops the photo's hidden location data.
 */
export async function uploadProfileImage(formData: FormData): Promise<Result> {
  const kind = formData.get("kind");
  if (!isImageKind(kind)) return { error: "Choose which picture this is." };
  const file = formData.get("file");
  if (!(file instanceof Blob) || file.size === 0) return { error: "Choose an image to upload." };
  const ending = IMAGE_TYPES[file.type];
  if (!ending) return { error: "Use a JPEG, PNG, WebP or GIF image." };
  if (file.size > MAX_IMAGE_BYTES) return { error: "That image is too large. Use one under 5 MB." };

  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Sign in to change your pictures." };

  const name = `${kind}-${Date.now()}.${ending}`;
  const path = `${user.id}/${name}`;
  const { error: uploadError } = await supabase.storage
    .from(BUCKET)
    .upload(path, file, { contentType: file.type, cacheControl: "31536000", upsert: false });
  if (uploadError) return { error: safeError("profileImages.upload", uploadError, UPLOAD_FAILED) };

  const url = supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
  const { data: saved, error: saveError } = await save(supabase, user.id, kind, url);
  if (saveError || !saved) {
    await supabase.storage.from(BUCKET).remove([path]);
    if (!saveError) {
      return { error: isShopImage(kind) ? "Set up your shop before adding its pictures." : UPLOAD_FAILED };
    }
    return { error: safeError("profileImages.save", saveError, UPLOAD_FAILED) };
  }

  await removeOldFiles(supabase, user.id, kind, name);
  await logAuditEvent(user.id, "profile.updated", kind, user.id);
  refresh(kind, user.id);
  return { url };
}

/** Takes a picture off the profile, business page or shop, and deletes its file. */
export async function removeProfileImage(kind: ImageKind): Promise<Result> {
  if (!isImageKind(kind)) return { error: "Choose which picture this is." };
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
