// Approved testimonials for the home and Business pages. Server only.
import { createClient } from "@/lib/supabase/server";
import { toPublicTestimonials, type PublicTestimonial } from "@/lib/testimonials";

/** Newest approved ones. Empty when there are none or they can't load, so the section stays off the page. */
export async function approvedTestimonials(limit = 3): Promise<PublicTestimonial[]> {
  try {
    const { data, error } = await createClient().rpc("nexgigs_testimonials_public", { p_limit: limit });
    if (error) {
      console.error("Testimonials failed to load", error.code);
      return [];
    }
    return toPublicTestimonials(data);
  } catch (error) {
    console.error("Testimonials failed to load", error instanceof Error ? error.name : "Unknown error");
    return [];
  }
}
