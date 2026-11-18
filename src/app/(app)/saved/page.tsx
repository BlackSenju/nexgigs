import Link from "next/link";
import { redirect } from "next/navigation";
import { Bookmark, BriefcaseBusiness, ChevronRight, ShoppingBag } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { getSavedJobs } from "@/lib/actions/analytics";
import { getFavoriteItems } from "@/lib/actions/social";

const priceFormatter = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export default async function SavedPage() {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [saved, listings] = await Promise.all([getSavedJobs(), getFavoriteItems()]);
  const jobs = saved.flatMap(({ job }) => job ?? []);

  return (
    <div className="mx-auto max-w-4xl space-y-8 px-4 py-6 sm:px-8 sm:py-10">
      <header>
        <h1 className="page-title">Saved</h1>
        <p className="mt-2 text-sm leading-6 text-zinc-400">Come back to gigs and listings you bookmarked.</p>
      </header>
      <section aria-labelledby="saved-gigs">
        <div className="mb-3 flex items-center justify-between gap-4">
          <h2 id="saved-gigs" className="flex items-center gap-2 font-semibold">
            <BriefcaseBusiness aria-hidden="true" className="h-4 w-4 text-brand-accent" /> Gigs
          </h2>
          <Link href="/jobs" className="rounded text-sm font-medium text-brand-accent hover:underline">Browse gigs</Link>
        </div>
        {jobs.length ? (
          <ul className="divide-y divide-line rounded-xl border border-line bg-card">
            {jobs.map((job) => (
              <li key={job.id}>
                <Link href={`/jobs/${job.id}`} className="flex items-center justify-between gap-4 rounded-lg p-4 hover:bg-zinc-800/40">
                  <div className="min-w-0">
                    <p className="break-words text-sm font-semibold">{job.title}</p>
                    <p className="mt-1 text-sm text-zinc-400">
                      {[job.city, job.status && (job.status === "open" ? "Open" : job.status.replaceAll("_", " "))].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-zinc-400" />
                </Link>
              </li>
            ))}
          </ul>
        ) : <EmptySaved>Save a gig from its details page to keep it here.</EmptySaved>}
      </section>
      <section aria-labelledby="saved-listings">
        <div className="mb-3 flex items-center justify-between gap-4">
          <h2 id="saved-listings" className="flex items-center gap-2 font-semibold">
            <ShoppingBag aria-hidden="true" className="h-4 w-4 text-brand-accent" /> Shop listings
          </h2>
          <Link href="/shop" className="rounded text-sm font-medium text-brand-accent hover:underline">Browse shop</Link>
        </div>
        {listings.error ? (
          <p role="alert" className="auth-error">We couldn&apos;t load your saved listings. Try refreshing the page.</p>
        ) : listings.items.length ? (
          <ul className="divide-y divide-line rounded-xl border border-line bg-card">
            {listings.items.map((item) => (
              <li key={item.id}>
                <Link href={`/shop/${item.id}`} className="flex items-center gap-4 rounded-lg p-4 hover:bg-zinc-800/40">
                  <div className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-md bg-background">
                    {item.image_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={item.image_url} alt="" className="h-full w-full object-cover" />
                    ) : <ShoppingBag aria-hidden="true" className="h-4 w-4 text-zinc-400" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-sm font-semibold">{item.title}</p>
                    <p className="mt-1 text-sm text-zinc-400">{priceFormatter.format(Number(item.price))}</p>
                  </div>
                  <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-zinc-400" />
                </Link>
              </li>
            ))}
          </ul>
        ) : <EmptySaved>Save a shop listing to find it here later.</EmptySaved>}
      </section>
    </div>
  );
}

function EmptySaved({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-center gap-3 rounded-xl border border-dashed border-line p-5 text-sm text-zinc-400">
      <Bookmark aria-hidden="true" className="h-4 w-4 shrink-0" />{children}
    </p>
  );
}
