import type { ReactNode } from "react";
import Link from "next/link";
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
 *
 * Surfaces, text and borders use the app's tokens; only the seller's own
 * brand colour (from `StorefrontTheme`) is theirs to choose.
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
  const { storefront, businessName, packages, shopClosed } = view;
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
            ownerId={storefront.user_id}
          />
        );
      case "packages":
        return (
          // Collapses when the catalog renders nothing, so it leaves no gap.
          <div key={section} id="packages" className="scroll-mt-6 empty:hidden">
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
        return <PhotosSection key={section} photos={storefront.photo_gallery} businessName={businessName} />;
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
      className="min-h-screen bg-background text-foreground"
    >
      {banner}
      <main className="mx-auto max-w-page space-y-10 px-4 py-6 sm:space-y-12 sm:px-8 sm:py-10">
        {shopClosed && (
          <p role="status" className="rounded-card border border-line-strong bg-surface-raised px-4 py-3 text-sm text-fg-muted">
            <strong className="text-foreground">This shop is closed for now.</strong>{" "}
            {isOwnerPreview
              ? "Nobody can order and your listings are hidden. Reopen it in Settings → Account and data."
              : `${businessName} isn't taking orders at the moment. Check back later.`}
          </p>
        )}
        {storefront.sections.map(renderSection)}

        <footer className="border-t border-line pb-8 pt-6 text-center text-xs text-fg-subtle">
          Powered by{" "}
          <Link href="/" className="rounded font-semibold text-fg-muted underline-offset-2 hover:text-foreground hover:underline">
            NexGigs
          </Link>
        </footer>
      </main>
    </StorefrontTheme>
  );
}
