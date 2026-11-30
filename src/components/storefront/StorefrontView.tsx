import type { ReactNode } from "react";
import type { StorefrontPublicView, StorefrontSection } from "@/lib/actions/storefronts";
import { StorefrontTheme } from "@/components/storefront/StorefrontTheme";
import { HeroSection } from "@/components/storefront/sections/HeroSection";
import { PackagesSection } from "@/components/storefront/sections/PackagesSection";
import { AboutSection } from "@/components/storefront/sections/AboutSection";
import { HowItWorksSection } from "@/components/storefront/sections/HowItWorksSection";
import { PhotosSection } from "@/components/storefront/sections/PhotosSection";
import { FaqsSection } from "@/components/storefront/sections/FaqsSection";
import { ContactSection } from "@/components/storefront/sections/ContactSection";

/**
 * Renders a storefront exactly as the public sees it. Shared by the public
 * `/store/[slug]` page and the owner-only preview so the two can't drift.
 * `banner` sits above the page (the preview uses it to say what's public).
 */
export function StorefrontView({
  view,
  isOwnerPreview = false,
  banner,
}: {
  view: StorefrontPublicView;
  isOwnerPreview?: boolean;
  banner?: ReactNode;
}) {
  const { storefront, businessName, packages } = view;
  const showsCatalog = storefront.sections.includes("packages");

  function renderSection(section: StorefrontSection) {
    switch (section) {
      case "hero":
        return (
          <HeroSection
            key={section}
            businessName={businessName}
            tagline={storefront.tagline}
            heroImageUrl={storefront.hero_image_url}
            logoKind={storefront.logo_kind}
            logoValue={storefront.logo_value}
            primaryCtaHref={packages.length > 0 && showsCatalog ? "#packages" : undefined}
            primaryCtaLabel="Browse catalog"
          />
        );
      case "packages":
        return (
          <div key={section} id="packages">
            <PackagesSection items={packages} isOwnerPreview={isOwnerPreview} />
          </div>
        );
      case "about":
        return (
          <AboutSection
            key={section}
            aboutHtml={storefront.about_html}
            serviceAreas={storefront.service_areas}
          />
        );
      case "how_it_works":
        return <HowItWorksSection key={section} steps={storefront.how_it_works} />;
      case "photos":
        return <PhotosSection key={section} photos={storefront.photo_gallery} />;
      case "faqs":
        return <FaqsSection key={section} faqs={storefront.faqs} />;
      case "contact":
        return (
          <ContactSection
            key={section}
            social={storefront.social_links}
            businessName={businessName}
          />
        );
      default:
        return null;
    }
  }

  return (
    <StorefrontTheme
      brandColor={storefront.brand_color}
      accentColor={storefront.accent_color}
      className="min-h-screen bg-black"
    >
      {banner}
      <main className="max-w-5xl mx-auto px-4 py-6 sm:py-8 space-y-6 sm:space-y-8">
        {storefront.sections.map(renderSection)}

        <footer className="pt-8 pb-12 text-center text-xs text-zinc-600">
          Powered by{" "}
          <a href="/" className="font-bold text-zinc-400 hover:text-white">
            NexGigs
          </a>{" "}
          · Milwaukee&apos;s local business platform
        </footer>
      </main>
    </StorefrontTheme>
  );
}
