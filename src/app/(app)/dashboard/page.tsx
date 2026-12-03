import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { redirect } from "next/navigation";
import Link from "next/link";
import { Bell, Bookmark, BriefcaseBusiness, Building2, ChevronRight, MapPin, MessageSquare, Plus, Receipt, Search, ShoppingBag, Store, Users } from "lucide-react";
import { EarningsTracker } from "@/components/earnings/earnings-tracker";
import { getUnreadCount } from "@/lib/actions/notifications";
import { getOnboardingStatus } from "@/lib/actions/onboarding";
import { WelcomeModal } from "@/components/onboarding/welcome-modal";
import { GettingStartedChecklist } from "@/components/onboarding/getting-started-checklist";
import { notifyAdmin } from "@/lib/admin-notify";
import { sendEmail, welcomeEmail } from "@/lib/email";

/**
 * Self-healing profile creation. If the user is authenticated but has
 * no profile row (e.g. OAuth signup that didn't complete profile insert),
 * create one server-side using the admin client. This guarantees that
 * any user landing on the dashboard always has a profile.
 */
/** What the overview shows. Named, because a session can't select every column. */
const OVERVIEW_PROFILE_COLUMNS = "first_name, last_initial, avatar_url, banner_url, city, state, is_poster";

async function ensureProfileExists(userId: string, email: string, fullName: string | null) {
  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return null; // service role missing — can't auto-heal
  }

  const nameParts = (fullName ?? "").split(" ").filter(Boolean);
  const firstName = nameParts[0] || email.split("@")[0] || "User";
  const lastInitial = (nameParts[1]?.[0] || "X").toUpperCase();

  const { error: insertErr } = await admin
    .from("nexgigs_profiles")
    .insert({
      id: userId,
      first_name: firstName,
      last_initial: lastInitial,
      city: "",
      state: "",
      zip_code: "",
      is_gigger: true,
      is_poster: true,
    });

  if (insertErr) return null;

  // Best-effort companion rows
  const displayName = `${firstName} ${lastInitial}.`;
  await Promise.all([
    admin.from("nexgigs_user_xp").insert({ user_id: userId }).then(() => null, () => null),
    admin.from("nexgigs_user_ratings").insert({ user_id: userId }).then(() => null, () => null),
  ]);

  // AWAIT admin notification — fire-and-forget doesn't work on Vercel
  // because pending promises are killed when the serverless function returns.
  const notifyResult = await notifyAdmin({
    eventType: "new_signup",
    title: `New User: ${displayName}`,
    description: `${email} just created a NexGigs account.`,
    metadata: {
      email,
      name: displayName,
      accountType: "gigger",
      provider: "google",
      userId,
    },
  });

  if (!notifyResult.discord.sent) {
    console.error("[dashboard self-heal] Discord failed:", notifyResult.discord.error);
  }
  if (!notifyResult.email.sent) {
    console.error("[dashboard self-heal] Email failed:", notifyResult.email.error);
  }

  // Welcome email to the new user
  try {
    const welcome = welcomeEmail(firstName);
    await sendEmail(email, welcome.subject, welcome.html);
  } catch (err) {
    console.error("[dashboard self-heal] Welcome email failed:", err);
  }

  // Re-read the freshly created profile
  const { data } = await admin
    .from("nexgigs_profiles")
    .select(OVERVIEW_PROFILE_COLUMNS)
    .eq("id", userId)
    .maybeSingle();
  return data;
}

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
    profile = await ensureProfileExists(
      user.id,
      user.email ?? "unknown",
      (user.user_metadata?.full_name as string) ?? null
    );
  }

  const [{ data: xp }, onboarding, unread] = await Promise.all([
    supabase.from("nexgigs_user_xp").select("*").eq("user_id", user.id).maybeSingle(),
    getOnboardingStatus(),
    getUnreadCount(),
  ]);

  const location = [profile?.city, profile?.state].filter(Boolean).join(", ");
  const stats = [
    { label: "Gigs completed", value: Number(xp?.gigs_completed ?? 0).toLocaleString("en-US") },
    { label: "Total earned", value: new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(xp?.total_earned ?? 0)) },
    { label: "Reward points", value: Number(xp?.total_xp ?? 0).toLocaleString("en-US"), href: "/rewards" },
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
            <li key={href} className="bg-card">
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
