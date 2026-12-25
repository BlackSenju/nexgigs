"use server";

import { createClient } from "@/lib/supabase/server";
import { safeError } from "@/lib/safe-error";

/**
 * Toggle follow a user. Returns whether you are now following them.
 */
export async function toggleFollow(targetUserId: string): Promise<{ following: boolean; error?: string }> {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { following: false, error: "Not authenticated" };
  if (user.id === targetUserId) return { following: false, error: "Cannot follow yourself" };

  const { data, error } = await supabase.rpc("toggle_follow", {
    follower_input: user.id,
    following_input: targetUserId,
  });

  if (error) return { following: false, error: safeError("social.toggleFollow", error, "We couldn't save that. Please try again.") };
  return { following: Boolean(data) };
}

/**
 * Check if current user follows a specific user.
 */
export async function isFollowing(targetUserId: string): Promise<boolean> {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return false;

  const { data } = await supabase
    .from("nexgigs_follows")
    .select("id")
    .eq("follower_id", user.id)
    .eq("following_id", targetUserId)
    .maybeSingle();

  return !!data;
}

/**
 * Get followers for a user.
 */
export async function getFollowers(userId: string) {
  const supabase = createClient();
  const { data } = await supabase
    .from("nexgigs_follows")
    .select("follower:nexgigs_profiles!follower_id(id, first_name, last_initial, avatar_url, city, state)")
    .eq("following_id", userId)
    .order("created_at", { ascending: false });
  return data ?? [];
}

/**
 * Get who a user is following.
 */
export async function getFollowing(userId: string) {
  const supabase = createClient();
  const { data } = await supabase
    .from("nexgigs_follows")
    .select("following:nexgigs_profiles!following_id(id, first_name, last_initial, avatar_url, city, state)")
    .eq("follower_id", userId)
    .order("created_at", { ascending: false });
  return data ?? [];
}

/**
 * Toggle favorite a shop item.
 */
export async function toggleFavoriteItem(itemId: string): Promise<{ favorited: boolean; error?: string }> {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { favorited: false, error: "Not authenticated" };

  const { data: item } = await supabase.from("nexgigs_shop_items")
    .select("id").eq("id", itemId).eq("is_active", true).maybeSingle();
  if (!item) return { favorited: false, error: "This listing is no longer available" };

  const { data, error } = await supabase.rpc("toggle_favorite_item", {
    user_input: user.id,
    item_input: itemId,
  });

  if (error) return { favorited: false, error: safeError("social.toggleFavoriteItem", error, "We couldn't save that. Please try again.") };
  return { favorited: Boolean(data) };
}

/**
 * Get all favorited items for current user.
 */
export async function getFavoriteItems() {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { items: [], error: false };

  const { data, error } = await supabase
    .from("nexgigs_favorites")
    .select("item:nexgigs_shop_items!inner(id, title, price, image_url, listing_type, recurring_interval)")
    .eq("user_id", user.id)
    .eq("item.is_active", true)
    .order("created_at", { ascending: false });

  return { items: (data ?? []).flatMap(({ item }) => item ?? []), error: Boolean(error) };
}

export async function isFavoriteItem(itemId: string): Promise<boolean> {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return false;

  const { data } = await supabase.from("nexgigs_favorites")
    .select("item:nexgigs_shop_items!inner(id)")
    .eq("user_id", user.id).eq("item.id", itemId).maybeSingle();
  return Boolean(data);
}
