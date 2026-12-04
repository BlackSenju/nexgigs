import { notFound, permanentRedirect } from "next/navigation";
import type { Metadata } from "next";
import { getStorefrontPublicView } from "@/lib/actions/storefronts";
import { StorefrontView } from "@/components/storefront/StorefrontView";
import { SafetyActions } from "@/components/safety/safety-actions";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const revalidate = 60; // ISR — refresh published storefronts every minute

interface PageProps {
  params: { slug: string };
}

/**
 * SEO metadata. Tagline → description; hero image → og:image; business name +
 * city in the title. Falls back gracefully if any field is missing.
 */
export async function generateMetadata(
  { params }: PageProps,
): Promise<Metadata> {
  const { view } = await getStorefrontPublicView(params.slug);
  if (!view) {
    return { title: "Storefront not found · NexGigs" };
  }
  const { storefront, businessName } = view;
  const title = `${businessName} · NexGigs`;
  const description =
    storefront.tagline ?? `${businessName} — local on NexGigs.`;
  const ogImages = storefront.hero_image_url
    ? [{ url: storefront.hero_image_url, alt: businessName }]
    : undefined;
  return {
    title,
    description,
    openGraph: { title, description, images: ogImages, type: "website" },
    twitter: { card: "summary_large_image", title, description, images: ogImages?.map((i) => i.url) },
    alternates: { canonical: `/store/${storefront.slug}` },
  };
}

export default async function StorefrontPage({ params }: PageProps) {
  const { view, redirectTo } = await getStorefrontPublicView(params.slug);
  // The seller renamed their store: keep links people already shared working.
  if (redirectTo) permanentRedirect(`/store/${redirectTo}`);
  if (!view) notFound();

  // Report and Block for signed-in visitors who don't own the shop.
  const { data: { user } } = await createClient().auth.getUser();
  const owner = view.storefront.user_id;

  return (
    <>
      <StorefrontView view={view} />
      {user && user.id !== owner && (
        <div className="mx-auto max-w-page px-4 pb-10 sm:px-8">
          <SafetyActions
            target={{ type: "storefront", id: view.storefront.id }}
            member={{ id: owner, name: view.businessName }}
          />
        </div>
      )}
    </>
  );
}
