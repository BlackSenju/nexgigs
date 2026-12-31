"use server";

import { createClient } from "@/lib/supabase/server";
import { logAuditEvent } from "@/lib/audit";
import { safeError } from "@/lib/safe-error";
import { stripMetadata } from "@/lib/strip-metadata";
import { MAX_UPLOAD_BYTES, isPhotoType, isVideoType } from "@/lib/upload-limits";

const BUCKET = "portfolio";
const UPLOAD_FAILED = "The upload didn't go through. Please try again.";
const NOT_A_REAL_FILE = "That file is damaged or isn't the type it says it is. Try another one.";

type Supabase = ReturnType<typeof createClient>;

/**
 * The picked file with its hidden details (place, time, phone) taken out.
 *
 * The type list also keeps out .html, .svg and .js files, which would run as
 * web pages from our storage address. The browser's word for the type isn't
 * trusted: stripMetadata checks the bytes, and the bucket has its own list.
 */
async function readUpload(formData: FormData, allows: (type: string) => boolean, wrongType: string) {
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a file to upload." };
  if (!allows(file.type)) return { error: wrongType };
  if (file.size > MAX_UPLOAD_BYTES) return { error: "That file is too large. Use one under 4 MB." };
  const bytes = stripMetadata(new Uint8Array(await file.arrayBuffer()), file.type);
  if (!bytes) return { error: NOT_A_REAL_FILE };
  return { file, bytes };
}

/** Puts the file in the member's own folder, the only one storage lets them write to. */
async function storeFile(supabase: Supabase, userId: string, prefix: string, file: File, bytes: Uint8Array, scope: string) {
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  const path = `${userId}/${prefix}${Date.now()}_${safeName}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, bytes, { contentType: file.type });
  if (error) return { error: safeError(scope, error, UPLOAD_FAILED) };
  return { url: supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl };
}

/**
 * Upload a portfolio item.
 * File path: portfolio/{userId}/{timestamp}_{filename}
 */
export async function uploadPortfolioItem(formData: FormData) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Not authenticated" };

  const upload = await readUpload(
    formData, (type) => isPhotoType(type) || isVideoType(type), "Use a JPEG, PNG, WebP or GIF image, or an MP4 video.");
  if (!upload.file) return { error: upload.error };
  const { file, bytes } = upload;

  const title = formData.get("title") as string;
  const description = formData.get("description") as string;
  const category = formData.get("category") as string;

  const stored = await storeFile(supabase, user.id, "", file, bytes, "uploads.uploadPortfolioItem");
  if (!stored.url) return { error: stored.error };

  // Insert portfolio record
  const { data: item, error: insertError } = await supabase
    .from("nexgigs_portfolio")
    .insert({
      user_id: user.id,
      title: title || file.name,
      description: description || null,
      category: category || null,
      media_url: stored.url,
      media_type: isVideoType(file.type) ? "video" : "image",
    })
    .select()
    .single();

  if (insertError) return { error: safeError("uploads.uploadPortfolioItem", insertError, UPLOAD_FAILED) };

  await logAuditEvent(user.id, "profile.updated", "portfolio", item.id);

  return { item };
}

/**
 * Upload an image for a shop listing.
 * File path: portfolio/{userId}/shop_{timestamp}_{filename}
 * Returns the public URL.
 */
export async function uploadShopImage(formData: FormData): Promise<{ imageUrl?: string; error?: string }> {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Sign in to add photos." };

  const upload = await readUpload(formData, isPhotoType, "Use a JPEG, PNG, WebP or GIF image.");
  if (!upload.file) return { error: upload.error };

  const stored = await storeFile(supabase, user.id, "shop_", upload.file, upload.bytes, "uploads.shopImage");
  return stored.url ? { imageUrl: stored.url } : { error: stored.error };
}

/**
 * Delete a portfolio item.
 */
export async function deletePortfolioItem(itemId: string) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return { error: "Not authenticated" };

  // Get the item to find the file path
  const { data: item } = await supabase
    .from("nexgigs_portfolio")
    .select("media_url")
    .eq("id", itemId)
    .eq("user_id", user.id)
    .single();

  if (!item) return { error: "Item not found" };

  // Extract path from URL
  const url = item.media_url;
  const pathMatch = url.match(/portfolio\/(.+)$/);
  if (pathMatch) {
    await supabase.storage.from("portfolio").remove([pathMatch[1]]);
  }

  // Delete record
  await supabase
    .from("nexgigs_portfolio")
    .delete()
    .eq("id", itemId)
    .eq("user_id", user.id);

  return { success: true };
}
