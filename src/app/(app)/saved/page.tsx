import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, Bookmark } from "lucide-react";
import { GigCard, type GigCardData } from "@/components/jobs/gig-card";
import { ListingCard, ListingGrid } from "@/components/shop/listing-card";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Notice } from "@/components/ui/notice";
import { PageContainer, PageHeader } from "@/components/ui/page-header";
import { createClient } from "@/lib/supabase/server";
import { getSavedJobs } from "@/lib/actions/analytics";
import { getFavoriteItems } from "@/lib/actions/social";
import { catalogPriceSuffix, tidyPlace } from "@/lib/shop-card";

// Reads the signed-in session, so it is never built ahead of time.
export const dynamic = "force-dynamic";

type SavedJob = NonNullable<Awaited<ReturnType<typeof getSavedJobs>>[number]["job"]>;
type SavedJobRow = SavedJob extends readonly (infer Row)[] ? Row : SavedJob;

/** A saved gig as the shared gig card shows it. Carries no coordinates. */
function toGigCard(job: SavedJobRow): GigCardData {
  const poster = Array.isArray(job.poster) ? job.poster[0] ?? null : job.poster;
  return {
    id: job.id,
    title: job.title,
    category: job.category,
    city: tidyPlace(job.city),
    neighborhood: job.neighborhood,
    price: job.price,
    priceMin: job.price_min,
    priceMax: job.price_max,
    hourlyRate: job.hourly_rate,
    durationType: job.duration_type,
    isUrgent: job.is_urgent,
    posterName: poster?.first_name ? `${poster.first_name}${poster.last_initial ? ` ${poster.last_initial}.` : ""}` : null,
    posterId: job.poster_id,
    createdAt: job.created_at,
    applicationsCount: job.applications_count,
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

export default async function SavedPage() {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [saved, listings] = await Promise.all([getSavedJobs(), getFavoriteItems()]);
  // A removed gig's page is closed, so its words don't stay here either.
  const jobs = saved.flatMap(({ job }) => job ?? []).filter((job) => job.status !== "cancelled");
  const nothingSaved = jobs.length === 0 && listings.items.length === 0 && !listings.error;

  return (
    <PageContainer>
      <PageHeader title="Saved" description="Gigs and shop listings you bookmarked, in one place." />

      {nothingSaved ? (
        <EmptyState
          icon={Bookmark}
          title="Nothing saved yet"
          description="Tap Save on a gig or a shop listing and it will be kept here for later."
          action={(
            <>
              <ButtonLink href="/shop">Browse the shop</ButtonLink>
              <ButtonLink href="/jobs" variant="outline">Browse gigs</ButtonLink>
            </>
          )}
        />
      ) : (
        <div className="space-y-12">
          <section aria-labelledby="saved-listings">
            <SectionHeading id="saved-listings" title="Shop listings" href="/shop" linkLabel="Browse shop" />
            {listings.error ? (
              <Notice tone="warning">We couldn&apos;t load your saved listings. Refresh the page to try again.</Notice>
            ) : listings.items.length ? (
              <ListingGrid>
                {listings.items.map((item) => (
                  <ListingCard
                    key={item.id}
                    listing={{
                      id: item.id,
                      title: item.title,
                      price: Number(item.price),
                      priceSuffix: catalogPriceSuffix(item.listing_type, item.recurring_interval),
                      imageUrl: item.image_url,
                    }}
                    headingLevel="h3"
                  />
                ))}
              </ListingGrid>
            ) : (
              <p className="rounded-card border border-dashed border-line-strong px-4 py-6 text-sm text-fg-muted">
                No saved listings. Save one from its page to find it here later.
              </p>
            )}
          </section>

          <section aria-labelledby="saved-gigs">
            <SectionHeading id="saved-gigs" title="Gigs" href="/jobs" linkLabel="Browse gigs" />
            {jobs.length ? (
              <ul className="grid gap-4 lg:grid-cols-2">
                {jobs.map((job) => {
                  const status = job.status && job.status !== "open" ? job.status.replaceAll("_", " ") : null;
                  return (
                    <li key={job.id} className="flex flex-col gap-2">
                      <GigCard gig={toGigCard(job)} headingLevel="h3" className="flex-1" />
                      {status && <p className="px-1 text-xs text-fg-muted">No longer open. Status: {status}.</p>}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="rounded-card border border-dashed border-line-strong px-4 py-6 text-sm text-fg-muted">
                No saved gigs. Save a gig from its details page to keep it here.
              </p>
            )}
          </section>
        </div>
      )}
    </PageContainer>
  );
}
