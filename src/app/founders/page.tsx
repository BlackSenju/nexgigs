import type { Metadata } from "next";
import Link from "next/link";
import { BadgeCheck, CalendarDays, Smartphone, Users } from "lucide-react";
import { getFounderSpotsLeft } from "@/lib/actions/founders";
import { FOUNDER_LIMIT, FOUNDER_PERKS, LAUNCH_AREA_NAME, isReferralCode, normalizeSignupSource } from "@/lib/founders";
import { FoundersForm } from "./founders-form";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const metadata: Metadata = {
  title: `Founding ${FOUNDER_LIMIT} | NexGigs`,
  description: `Be one of the first ${FOUNDER_LIMIT} ${LAUNCH_AREA_NAME} sellers and gig workers on NexGigs. Free shop, founding badge, and 6 months of a paid plan free.`,
  openGraph: {
    title: `Join the NexGigs Founding ${FOUNDER_LIMIT}`,
    description: `${LAUNCH_AREA_NAME} sellers and gig workers: claim a founding spot before we launch.`,
    url: "https://nexgigs.com/founders",
  },
};

const PERK_ICONS = [BadgeCheck, CalendarDays, Users, Smartphone];

type Param = string | string[] | undefined;
const first = (value: Param) => (Array.isArray(value) ? value[0] : value);

export default async function FoundersPage({ searchParams }: {
  searchParams: { ref?: Param; src?: Param; utm_source?: Param };
}) {
  const ref = first(searchParams.ref)?.trim().toUpperCase();
  // ?src= on our own links (posts, bios, flyers); utm_source on ads and scheduled posts.
  const source = normalizeSignupSource(first(searchParams.src) ?? first(searchParams.utm_source)) ?? undefined;
  const spotsLeft = await getFounderSpotsLeft();

  return (
    <div className="min-h-screen bg-background">
      <div className="border-b border-zinc-800">
        <div className="max-w-4xl mx-auto px-4 py-6">
          <Link href="/" className="text-xl font-black">
            <span className="text-accent-ink">Nex</span>
            <span className="text-foreground">Gigs</span>
          </Link>
        </div>
      </div>

      <div className="max-w-4xl mx-auto px-4 py-10 sm:py-14 grid gap-10 md:grid-cols-2">
        <div>
          <span className="inline-block text-xs font-medium text-accent-ink bg-brand-orange/10 px-3 py-1 rounded-full">
            {LAUNCH_AREA_NAME} first
          </span>
          <h1 className="mt-4 text-3xl sm:text-4xl font-black text-foreground">
            Join the Founding {FOUNDER_LIMIT}
          </h1>
          <p className="mt-3 text-zinc-400 leading-relaxed">
            NexGigs is where {LAUNCH_AREA_NAME} neighbors sell what they make and get hired for what they do.
            We&apos;re opening to {FOUNDER_LIMIT} local sellers and gig workers first.
          </p>

          {spotsLeft !== null && (
            <p className="mt-5 text-sm font-bold text-foreground">
              {spotsLeft > 0
                ? <><span className="text-accent-ink text-2xl font-black">{spotsLeft}</span> of {FOUNDER_LIMIT} spots left</>
                : "The founding spots are taken. Join the waitlist and you're next in line."}
            </p>
          )}

          <ul className="mt-6 space-y-4">
            {FOUNDER_PERKS.map((perk, i) => {
              const Icon = PERK_ICONS[i] ?? BadgeCheck;
              return (
                <li key={perk} className="flex gap-3">
                  <Icon className="w-5 h-5 text-accent-ink flex-shrink-0 mt-0.5" />
                  <span className="text-sm text-zinc-300">{perk}</span>
                </li>
              );
            })}
          </ul>

          <p className="mt-6 text-xs text-zinc-500 leading-relaxed">
            Founding spots are for people in the {LAUNCH_AREA_NAME} area (zip codes starting 530, 531 or 532).
            Anywhere else, you&apos;ll join the list for your area. The free plan months start when NexGigs opens to everyone.
          </p>
        </div>

        <div className="p-6 rounded-2xl bg-card border border-zinc-800 h-fit">
          <FoundersForm referralCode={isReferralCode(ref) ? ref : undefined} source={source} />
        </div>
      </div>
    </div>
  );
}
