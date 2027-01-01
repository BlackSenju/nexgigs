import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, BriefcaseBusiness, MapPin, Plus, ShoppingBag, Store } from "lucide-react";
import { HomeSearch } from "@/components/home/home-search";
import { GigCard } from "@/components/jobs/gig-card";
import { InstallAndBeta } from "@/components/landing/install-and-beta";
import { JsonLd } from "@/components/seo/json-ld";
import { ListingCard, ListingGrid } from "@/components/shop/listing-card";
import { TestimonialSection } from "@/components/testimonials/testimonial-section";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Notice } from "@/components/ui/notice";
import { GigListSkeleton, ListingGridSkeleton } from "@/components/ui/skeleton";
import { HOME_CITY, SERVICE_CATEGORIES } from "@/lib/constants";
import { newestGigs, newestListings } from "@/lib/home-feed";
import { toListingCard } from "@/lib/shop-card";
import { AFTER_SIGN_IN, safeNextPath } from "@/lib/route-access";
import { ensureProfileExists } from "@/lib/ensure-profile";
import { sendPendingWelcome } from "@/lib/welcome-on-confirm";
import { SITE_JSON_LD, pageMetadata } from "@/lib/seo";
import { createClient } from "@/lib/supabase/server";

export const metadata = pageMetadata({
  title: "NexGigs | Local gigs, help and shopping in Milwaukee",
  description: "Find local gigs, hire independent help, and discover products and services from Milwaukee sellers on NexGigs.",
  path: "/",
  shareTitle: "NexGigs — Your City. Your Skill. Your Money.",
});

// Signed-in visitors see their own city, so this page is never cached.
export const dynamic = "force-dynamic";

const GIG_CATEGORIES = SERVICE_CATEGORIES.map((category) => category.name);

const WAYS_IN = [
  { href: "/jobs", title: "Find a gig", body: "Browse paid work from people and businesses in your area.", icon: BriefcaseBusiness },
  { href: "/jobs/post", title: "Hire local help", body: "Post what you need done and hear from people who can help.", icon: MapPin },
  { href: "/shop/sell", title: "Sell what you make", body: "List a product or service, or open a free storefront.", icon: Store },
];

async function viewer() {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { signedIn: false, firstName: null, city: null };
  const { data: found } = await supabase
    .from("nexgigs_profiles")
    .select("first_name, city")
    .eq("id", user.id)
    .maybeSingle();
  // Sign-up lands here, and a Google sign-up has no profile yet: make it now.
  const profile = found ?? await ensureProfileExists<NonNullable<typeof found>>(
    user.id,
    user.email ?? "unknown",
    (user.user_metadata?.full_name as string) ?? null,
    "first_name, city",
  );
  // An email sign-up's welcome email waits until they've confirmed.
  await sendPendingWelcome(user, profile?.first_name as string | undefined);
  return {
    signedIn: true,
    firstName: (profile?.first_name as string | undefined)?.trim() || null,
    city: (profile?.city as string | undefined)?.trim() || null,
  };
}

function SectionHeading({ id, title, href, linkLabel }: { id: string; title: string; href: string; linkLabel: string }) {
  return (
    <div className="mb-4 flex items-end justify-between gap-4">
      <h2 id={id} className="section-title">{title}</h2>
      <Link href={href} className="inline-flex shrink-0 items-center gap-1 rounded text-sm font-medium text-fg-muted hover:text-foreground">
        {linkLabel} <ArrowRight aria-hidden="true" className="h-4 w-4" />
      </Link>
    </div>
  );
}

async function NewListings({ city }: { city: string }) {
  const { items, failed } = await newestListings(8);
  if (failed) {
    return <Notice tone="warning">We couldn&apos;t load listings just now. Refresh to try again.</Notice>;
  }
  if (items.length === 0) {
    return (
      <div className="rounded-card border border-dashed border-line-strong">
        <EmptyState
          icon={ShoppingBag}
          headingLevel="h3"
          title={`Be the first to sell in ${city}`}
          description="Nobody has listed anything yet. Add a product or service and it shows up here for shoppers nearby."
          action={<ButtonLink href="/shop/sell" variant="outline"><Plus aria-hidden="true" className="h-4 w-4" /> Create a listing</ButtonLink>}
        />
      </div>
    );
  }
  return (
    <ListingGrid>
      {items.map((item) => <ListingCard key={item.id} listing={toListingCard(item)} headingLevel="h3" />)}
    </ListingGrid>
  );
}

async function NewGigs({ city }: { city: string }) {
  const { items, failed } = await newestGigs(4);
  if (failed) {
    return <Notice tone="warning">We couldn&apos;t load gigs just now. Refresh to try again.</Notice>;
  }
  if (items.length === 0) {
    return (
      <div className="rounded-card border border-dashed border-line-strong">
        <EmptyState
          icon={BriefcaseBusiness}
          headingLevel="h3"
          title={`Post the first gig in ${city}`}
          description="No open gigs right now. Say what you need done and what you'll pay, and people nearby can apply."
          action={<ButtonLink href="/jobs/post" variant="outline"><Plus aria-hidden="true" className="h-4 w-4" /> Post a gig</ButtonLink>}
        />
      </div>
    );
  }
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      {items.map((gig) => <GigCard key={gig.id} gig={gig} headingLevel="h3" />)}
    </div>
  );
}

export default async function HomePage({ searchParams }: { searchParams?: { next?: string | string[] } }) {
  const { signedIn, firstName, city } = await viewer();
  // The auth return page sends people through here so their profile exists
  // (viewer, above) before they go back to the page they signed in from.
  const next = safeNextPath(searchParams?.next);
  if (signedIn && next !== AFTER_SIGN_IN) redirect(next);
  const place = city ?? HOME_CITY;

  return (
    <div className="mx-auto max-w-page px-4 sm:px-8">
      <JsonLd data={SITE_JSON_LD} />
      <section aria-labelledby="home-title" className="pb-10 pt-8 sm:pb-14 sm:pt-14">
        <p className="eyebrow flex items-center gap-1.5">
          <MapPin aria-hidden="true" className="h-3.5 w-3.5" /> {signedIn && city ? city : `${HOME_CITY}, Wisconsin`}
        </p>
        {signedIn ? (
          <h1 id="home-title" className="page-title mt-3">
            {firstName ? `What are you looking for, ${firstName}?` : "What are you looking for?"}
          </h1>
        ) : (
          <>
            <h1 id="home-title" className="mt-3 text-display text-foreground">Find work.<br />Shop local.</h1>
            <p className="mt-4 max-w-xl text-base leading-7 text-fg-muted sm:text-lg">
              Find your next gig, hire independent help, or discover what people near you make and sell.
            </p>
          </>
        )}
        <div className="mt-6 max-w-3xl sm:mt-8">
          <HomeSearch gigCategories={GIG_CATEGORIES} />
        </div>
      </section>

      <section aria-labelledby="home-shop" className="pb-12">
        <SectionHeading id="home-shop" title="New in the shop" href="/shop" linkLabel="Browse the shop" />
        <Suspense fallback={<ListingGridSkeleton count={4} />}>
          <NewListings city={place} />
        </Suspense>
      </section>

      <section aria-labelledby="home-gigs" className="pb-14">
        <SectionHeading id="home-gigs" title="Latest gigs" href="/jobs" linkLabel="Browse gigs" />
        <Suspense fallback={<GigListSkeleton count={2} />}>
          <NewGigs city={place} />
        </Suspense>
      </section>

      <Suspense fallback={null}>
        <TestimonialSection id="home-testimonials" className="pb-14" />
      </Suspense>

      {!signedIn && (
        <>
          <section aria-label="Ways to use NexGigs" className="grid gap-3 pb-14 sm:grid-cols-3">
            {WAYS_IN.map(({ href, title, body, icon: Icon }) => (
              <Link
                key={href}
                href={href}
                className="group rounded-card border border-line bg-card p-5 shadow-card transition-colors hover:border-line-strong"
              >
                <Icon aria-hidden="true" className="h-5 w-5 text-fg-muted" />
                <h2 className="mt-4 flex items-center gap-1.5 font-semibold text-foreground">
                  {title}
                  <ArrowRight aria-hidden="true" className="h-4 w-4 text-fg-subtle transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
                </h2>
                <p className="mt-1 text-sm leading-6 text-fg-muted">{body}</p>
              </Link>
            ))}
          </section>

          <div className="-mx-4 sm:-mx-8">
            <InstallAndBeta />
          </div>

          <footer className="-mx-4 border-t border-line px-4 py-8 sm:-mx-8 sm:px-8">
            <div className="flex flex-col justify-between gap-6 sm:flex-row">
              <p className="text-sm text-fg-muted">Your city. Your skill. Your money.</p>
              <nav aria-label="About NexGigs" className="flex flex-wrap gap-x-6 gap-y-3 text-sm text-fg-muted">
                <Link href="/how-it-works" className="rounded hover:text-foreground">How it works</Link>
                <Link href="/services/pet-waste-removal" className="rounded hover:text-foreground">Pet waste removal</Link>
                <Link href="/safety" className="rounded hover:text-foreground">Safety</Link>
                <Link href="/contact" className="rounded hover:text-foreground">Contact</Link>
                <Link href="/privacy" className="rounded hover:text-foreground">Privacy</Link>
                <Link href="/terms" className="rounded hover:text-foreground">Terms</Link>
              </nav>
            </div>
          </footer>
        </>
      )}
    </div>
  );
}
