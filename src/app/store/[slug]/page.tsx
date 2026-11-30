import { notFound, permanentRedirect } from "next/navigation";
import type { Metadata } from "next";
import { getStorefrontPublicView } from "@/lib/actions/storefronts";
import { StorefrontView } from "@/components/storefront/StorefrontView";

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

  return <StorefrontView view={view} />;
}
