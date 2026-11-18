import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowDownRight, ArrowRight, BriefcaseBusiness, MapPin, ShoppingBag, Store } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { BrandLink } from "@/components/layout/brand-link";
import { InstallAndBeta } from "@/components/landing/install-and-beta";

const entryPoints = [
  { href: "/jobs", title: "Find a gig", body: "Browse paid work from people and businesses in your area.", icon: BriefcaseBusiness },
  { href: "/jobs/post", title: "Hire local help", body: "Post what you need done and hear from people who can help.", icon: MapPin },
  { href: "/shop/sell", title: "List something for sale", body: "Share a product or service in the NexGigs marketplace.", icon: Store },
];

export default async function LandingPage({
  searchParams,
}: {
  searchParams: { signup_error?: string };
}) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (user) redirect("/dashboard");

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-line">
        <div className="mx-auto flex min-h-16 max-w-7xl items-center justify-between gap-4 px-5 sm:px-8">
          <BrandLink />
          <nav aria-label="Marketplace" className="hidden items-center gap-7 text-sm font-medium text-zinc-300 md:flex">
            <Link href="/jobs" className="rounded hover:text-white">Gigs</Link>
            <Link href="/shop" className="rounded hover:text-white">Shop</Link>
            <Link href="/how-it-works" className="rounded hover:text-white">How it works</Link>
          </nav>
          <div className="flex shrink-0 items-center gap-3 sm:gap-5">
            <Link href="/login" className="rounded text-sm font-semibold text-foreground hover:text-brand-accent">Sign in</Link>
            <Link href="/signup" className="rounded-lg bg-brand-orange px-3 py-2 text-sm font-semibold text-brand-black hover:bg-brand-accent sm:px-4">
              Join NexGigs
            </Link>
          </div>
        </div>
      </header>

      <main>
        {searchParams.signup_error && (
          <div role="alert" className="auth-error mx-5 mt-5 break-words sm:mx-auto sm:max-w-2xl">
            <p className="font-semibold">We couldn&apos;t finish signing you up.</p>
            <p className="mt-1">{searchParams.signup_error}</p>
            <Link href="/contact" className="mt-2 inline-block underline underline-offset-2">Contact support</Link>
          </div>
        )}

        <section className="mx-auto grid max-w-7xl gap-9 px-5 pb-12 pt-12 sm:px-8 sm:pb-16 sm:pt-16 lg:grid-cols-[1fr_1fr] lg:items-center lg:gap-12 lg:py-20">
          <div>
            <p className="flex items-center gap-2 text-sm font-semibold text-brand-accent">
              <MapPin aria-hidden="true" className="h-4 w-4" /> Milwaukee, Wisconsin
            </p>
            <h1 className="mt-5 text-[clamp(2.75rem,6vw,5.5rem)] font-extrabold leading-[0.99] tracking-[-0.062em] text-foreground">
              Find work.<br />Shop local.
            </h1>
            <p className="mt-5 max-w-md text-base leading-7 text-zinc-300 sm:text-lg">
              Find your next gig, hire independent help, or discover what people near you make and sell.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link href="/jobs" className="inline-flex min-h-12 items-center gap-2 rounded-lg bg-brand-orange px-5 text-sm font-bold text-brand-black hover:bg-brand-accent">
                Browse gigs <ArrowRight aria-hidden="true" className="h-4 w-4" />
              </Link>
              <Link href="/shop" className="inline-flex min-h-12 items-center gap-2 rounded-lg border border-line px-5 text-sm font-semibold text-foreground hover:border-zinc-500 hover:bg-card">
                <ShoppingBag aria-hidden="true" className="h-4 w-4" /> Explore the shop
              </Link>
            </div>
          </div>

          <figure>
            <div className="relative aspect-[4/3] overflow-hidden rounded-xl bg-card">
              <Image src="/media/milwaukee-public-market.jpg" alt="Vendors and shoppers inside Milwaukee Public Market" fill priority sizes="(min-width: 1024px) 45vw, 92vw" className="object-cover" />
            </div>
            <figcaption className="mt-3 flex flex-wrap justify-between gap-2 text-xs text-zinc-400">
              <span>Milwaukee Public Market</span>
              <span>
                <Link href="https://commons.wikimedia.org/wiki/File:Milwaukee_Public_Market_Interior.jpg" className="underline decoration-zinc-600 underline-offset-2 hover:text-white">Jeramey Jannene</Link>
                {" · "}
                <Link href="https://creativecommons.org/licenses/by/2.0/" className="underline decoration-zinc-600 underline-offset-2 hover:text-white">CC BY 2.0</Link>
              </span>
            </figcaption>
          </figure>
        </section>

        <section aria-label="Ways to use NexGigs" className="border-y border-line bg-card/60">
          <div className="mx-auto grid max-w-7xl px-5 sm:grid-cols-3 sm:divide-x sm:divide-line sm:px-8">
            {entryPoints.map(({ href, title, body, icon: Icon }) => (
              <Link key={href} href={href} className="group grid grid-cols-[auto_1fr_auto] gap-3 border-b border-line py-7 last:border-0 sm:border-0 sm:px-4 sm:first:pl-0 sm:last:pr-0 lg:gap-4 lg:px-7">
                <Icon aria-hidden="true" className="mt-0.5 h-5 w-5 text-brand-accent" />
                <div>
                  <h2 className="font-semibold text-foreground">{title}</h2>
                  <p className="mt-1 text-sm leading-6 text-zinc-400">{body}</p>
                </div>
                <ArrowDownRight aria-hidden="true" className="mt-1 h-4 w-4 text-zinc-400 group-hover:text-brand-accent" />
              </Link>
            ))}
          </div>
        </section>

        <InstallAndBeta />
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-7xl flex-col justify-between gap-7 px-5 py-8 sm:flex-row sm:px-8">
          <div>
            <BrandLink />
            <p className="mt-3 text-sm text-zinc-400">Your city. Your skill. Your money.</p>
          </div>
          <div className="flex flex-wrap items-start gap-x-6 gap-y-3 text-sm text-zinc-300">
            <Link href="/how-it-works" className="rounded hover:text-white">How it works</Link>
            <Link href="/contact" className="rounded hover:text-white">Contact</Link>
            <Link href="/privacy" className="rounded hover:text-white">Privacy</Link>
            <Link href="/terms" className="rounded hover:text-white">Terms</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
