import type { Metadata } from "next";
import { NOT_LISTED, pageMetadata, summarize } from "@/lib/seo";
import { tidyPlace } from "@/lib/shop-card";
import { createClient } from "@/lib/supabase/server";

/** The page itself loads in the browser; this gives search engines and link previews the gig's own title. */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const { data: gig, error } = await createClient()
    .from("nexgigs_jobs")
    .select("title, description, city, state, status")
    .eq("id", id)
    .maybeSingle();
  if (!gig) {
    // A failed query says nothing about the gig, so only a real "not found" is kept out of search.
    if (error) console.error("Gig title failed to load", error.code);
    return { title: "Gig | NexGigs", alternates: { canonical: null }, ...(error ? {} : { robots: NOT_LISTED }) };
  }
  // The words may be why it was removed, so they stay out of previews.
  if (gig.status === "cancelled") return { title: "Gig | NexGigs", alternates: { canonical: null }, robots: NOT_LISTED };
  const place = [tidyPlace(gig.city), gig.state?.toUpperCase()].filter(Boolean).join(", ");
  return {
    ...pageMetadata({
      title: `${gig.title}${place ? ` in ${place}` : ""} | NexGigs`,
      description: summarize(gig.description, "A local gig on NexGigs. See the details and send a bid."),
      path: `/jobs/${id}`,
    }),
    ...(gig.status === "open" ? {} : { robots: NOT_LISTED }),
  };
}

export default function GigLayout({ children }: { children: React.ReactNode }) {
  return children;
}
