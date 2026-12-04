import { FounderBadge } from "@/components/ui/founder-badge";
import { StorefrontLogo } from "../StorefrontLogo";

export interface HeroSectionProps {
  businessName: string;
  tagline: string | null;
  heroImageUrl: string | null;
  logoKind: "icon" | "image";
  logoValue: string | null;
  primaryCtaHref?: string;
  primaryCtaLabel?: string;
  /** The owner's account, for the Founding member badge. */
  ownerId?: string;
}

/**
 * The top of a storefront: the seller's cover photo (or a band of their brand
 * colour), then their logo, name and tagline on a neutral card so the text
 * stays readable whatever colour or photo they chose.
 */
export function HeroSection({
  businessName,
  tagline,
  heroImageUrl,
  logoKind,
  logoValue,
  primaryCtaHref,
  primaryCtaLabel = "See offerings",
  ownerId,
}: HeroSectionProps) {
  return (
    <section
      className="overflow-hidden rounded-card border border-line bg-card shadow-card"
      aria-labelledby="store-name"
    >
      {heroImageUrl ? (
        <div className="aspect-[3/1] bg-surface-raised">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={heroImageUrl} alt="" className="h-full w-full object-cover" />
        </div>
      ) : (
        <div aria-hidden="true" className="h-24 bg-[color:var(--sf-brand)] sm:h-32" />
      )}

      <div className="px-4 pb-6 sm:px-8 sm:pb-8">
        <StorefrontLogo
          kind={logoKind}
          value={logoValue}
          businessName={businessName}
          size={72}
          className="relative -mt-9 ring-4 ring-card"
        />

        <div className="mt-4 flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
          <div className="min-w-0 max-w-2xl">
            <h1 id="store-name" className="break-words text-3xl font-bold leading-tight tracking-tight text-foreground sm:text-4xl">
              {businessName}
            </h1>
            <FounderBadge userId={ownerId} size="md" className="mt-2" />
            {tagline && (
              <p className="mt-2 text-base leading-7 text-fg-muted sm:text-lg">{tagline}</p>
            )}
          </div>

          {primaryCtaHref && (
            <a
              href={primaryCtaHref}
              className="inline-flex min-h-12 w-full items-center justify-center rounded-control bg-[color:var(--sf-brand)] px-6 text-base font-semibold text-[color:var(--sf-on-brand)] ring-1 ring-line-strong transition-opacity hover:opacity-90 sm:w-auto"
            >
              {primaryCtaLabel}
            </a>
          )}
        </div>
      </div>
    </section>
  );
}
