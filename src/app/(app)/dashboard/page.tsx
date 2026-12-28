import { createClient } from "@/lib/supabase/server";
import { ensureProfileExists } from "@/lib/ensure-profile";
import { fetchTotalEarned } from "@/lib/total-earned";
import { sendPendingWelcome } from "@/lib/welcome-on-confirm";
import { redirect } from "next/navigation";
import Link from "next/link";
import { Bell, Bookmark, BriefcaseBusiness, Building2, ChevronRight, MapPin, MessageSquare, Plus, Receipt, Search, ShoppingBag, Store, Users } from "lucide-react";
import { EarningsTracker } from "@/components/earnings/earnings-tracker";
import { getUnreadCount } from "@/lib/actions/notifications";
import { getOnboardingStatus } from "@/lib/actions/onboarding";
import { WelcomeModal } from "@/components/onboarding/welcome-modal";
import { GettingStartedChecklist } from "@/components/onboarding/getting-started-checklist";

// Reads the signed-in session, so it is never built ahead of time.
export const dynamic = "force-dynamic";

/** What the overview shows. Named, because a session can't select every column. */
const OVERVIEW_PROFILE_COLUMNS = "first_name, last_initial, avatar_url, banner_url, city, state, is_poster";

export default async function DashboardPage() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  // Use maybeSingle so missing rows return null instead of erroring
  let { data: profile } = await supabase
    .from("nexgigs_profiles")
    .select(OVERVIEW_PROFILE_COLUMNS)
    .eq("id", user.id)
    .maybeSingle();

  // Self-heal: if the user has no profile, create one now
  if (!profile) {
    profile = await ensureProfileExists<NonNullable<typeof profile>>(
      user.id,
      user.email ?? "unknown",
      (user.user_metadata?.full_name as string) ?? null,
      OVERVIEW_PROFILE_COLUMNS,
    );
  }

  // An email sign-up's welcome email waits until they've confirmed.
  await sendPendingWelcome(user, profile?.first_name as string | undefined);

  const [{ data: xp }, earned, onboarding, unread] = await Promise.all([
    supabase.from("nexgigs_user_xp").select("gigs_completed, total_xp").eq("user_id", user.id).maybeSingle(),
    fetchTotalEarned(supabase, user.id),
    getOnboardingStatus(),
    getUnreadCount(),
  ]);

  const location = [profile?.city, profile?.state].filter(Boolean).join(", ");
  const stats = [
    { label: "Gigs completed", value: Number(xp?.gigs_completed ?? 0).toLocaleString("en-US") },
    { label: "Total earned", value: earned === null ? "—" : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(earned) },
    { label: "XP", value: Number(xp?.total_xp ?? 0).toLocaleString("en-US"), href: "/rewards" },
  ];

  const nextSteps = [
    { href: "/saved", label: "Saved", description: "Revisit gigs and shop listings you bookmarked.", icon: Bookmark },
    { href: "/notifications", label: "Notifications", description: unread ? `${unread} unread update${unread === 1 ? "" : "s"}` : "See application, hiring, and account updates.", icon: Bell },
    { href: "/gigs", label: "My gigs", description: "Follow the work you applied for or took on.", icon: BriefcaseBusiness },
    { href: "/messages", label: "Inbox", description: "Pick up a conversation where you left off.", icon: MessageSquare },
    { href: "/orders", label: "Orders", description: "Track what you bought in the shop and what you sold.", icon: Receipt },
  ];

  const tools = [
    { href: "/jobs", label: "Browse gigs", icon: Search },
    { href: "/jobs/post", label: "Post a gig", icon: Plus },
    { href: "/shop", label: "Shop", icon: ShoppingBag },
    { href: "/dashboard/storefront", label: "My storefront", icon: Store },
    { href: "/jobs/ai-matches", label: "Job matches", icon: BriefcaseBusiness },
    ...(profile?.is_poster ? [
      { href: "/gigs/applicants", label: "Manage applicants", icon: Users },
      { href: "/business", label: "Business tools", icon: Building2 },
    ] : []),
  ];

  return (
    <div className="mx-auto max-w-5xl space-y-8 px-4 py-6 sm:px-8 sm:py-10">
      <header>
        <h1 className="page-title">{profile?.first_name ? `Welcome back, ${profile.first_name}` : "Your overview"}</h1>
        {location && (
          <p className="mt-2 flex items-center gap-2 text-sm text-zinc-400">
            <MapPin aria-hidden="true" className="h-4 w-4" />{location}
          </p>
        )}
      </header>

      {onboarding && !onboarding.welcomed && <WelcomeModal
          firstName={profile?.first_name ?? "there"}
          lastInitial={profile?.last_initial ?? ""}
          avatarUrl={profile?.avatar_url ?? null}
          bannerUrl={profile?.banner_url ?? null}
        />}
      {onboarding && !onboarding.checklistDismissed && <GettingStartedChecklist initialStatus={onboarding} />}

      <section aria-labelledby="dashboard-activity">
        <h2 id="dashboard-activity" className="mb-3 text-lg font-semibold">Your activity</h2>
        <ul className="grid gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-2">
          {nextSteps.map(({ href, label, description, icon: Icon }) => (
            <li key={href} className="bg-card sm:last:odd:col-span-2">
              <Link href={href} className="flex h-full items-start gap-3 rounded-lg p-4 transition-colors hover:bg-zinc-800/50 focus-visible:outline-offset-[-3px] sm:p-5">
                <Icon aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-accent-ink" />
                <div className="min-w-0 flex-1">
                  <span className="text-sm font-semibold">{label}</span>
                  <p className="mt-1 text-sm text-zinc-400">{description}</p>
                </div>
                <ChevronRight aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400" />
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="dashboard-actions">
        <h2 id="dashboard-actions" className="mb-3 text-lg font-semibold">Marketplace tools</h2>
        <div className="flex flex-wrap gap-2">
          {tools.map(({ href, label, icon: Icon }) => (
            <Link href={href} key={href} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-line px-3 text-sm font-medium text-zinc-200 transition-colors hover:bg-card">
              <Icon aria-hidden="true" className="h-4 w-4 text-zinc-400" /> {label}
            </Link>
          ))}
        </div>
      </section>

      <section aria-labelledby="dashboard-summary">
        <h2 id="dashboard-summary" className="mb-3 text-lg font-semibold">Your totals</h2>
        <dl className="grid gap-3 sm:grid-cols-3">
          {stats.map(({ label, value, href }) => (
            <div key={label} className="rounded-xl border border-line bg-card p-4">
              <dt className="text-sm text-zinc-400">{label}</dt>
              <dd className="mt-1 text-2xl font-semibold tabular-nums">
                {href ? <Link href={href} className="hover:text-accent-ink-hover">{value}</Link> : value}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <EarningsTracker />
    </div>
  );
}
