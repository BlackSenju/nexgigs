import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { safeError } from "@/lib/safe-error";
import { logout } from "@/lib/actions/auth";
import { formatDeletionDate } from "@/lib/account-deletion";
import { LEAVING_PATH } from "@/lib/route-access";
import { KeepAccountButton } from "./keep-account-button";

export const metadata: Metadata = { title: "Keep your account? | NexGigs", robots: { index: false } };
export const dynamic = "force-dynamic";

/**
 * Where a member who asked to delete their account lands when they sign back
 * in (the middleware sends them here from every page that needs an account).
 */
export default async function LeavingPage() {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(`/login?redirect=${encodeURIComponent(LEAVING_PATH)}`);

  const { data: profile } = await supabase.rpc("nexgigs_my_profile")
    .select("first_name, deletion_scheduled_for").maybeSingle();

  if (!profile?.deletion_scheduled_for) {
    // Kept already (or never asked): clear the sign-in note so the middleware stops sending them here.
    if (user.app_metadata?.deletion_scheduled_for) await clearLeavingNote(user.id);
    redirect("/dashboard");
  }

  return (
    <div className="min-h-screen bg-background">
      <div className="border-b border-line">
        <div className="mx-auto max-w-2xl px-4 py-6">
          <Link href="/" className="text-xl font-bold">
            <span className="text-accent-ink">Nex</span><span className="text-foreground">Gigs</span>
          </Link>
        </div>
      </div>
      <main className="mx-auto max-w-lg px-4 py-12">
        <h1 className="text-2xl font-bold text-foreground">Welcome back{profile.first_name ? `, ${profile.first_name}` : ""}</h1>
        <p className="mt-3 text-zinc-400">
          Your account is set to be deleted on{" "}
          <strong className="text-foreground">{formatDeletionDate(profile.deletion_scheduled_for)}</strong>.
          Until then your profile, shop and gigs are hidden.
        </p>
        <p className="mt-3 text-zinc-400">
          Keep your account and everything comes back as it was, including your shop if deleting closed it.
        </p>
        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <KeepAccountButton />
          <form action={logout}>
            <button type="submit" className="w-full rounded-lg border border-line-strong px-4 py-2.5 text-sm text-zinc-300 hover:text-foreground sm:w-auto">
              Carry on with deleting, and sign out
            </button>
          </form>
        </div>
        <p className="mt-8 text-xs text-zinc-500">
          <Link href="/account/delete" className="underline hover:text-zinc-300">How account deletion works</Link>
        </p>
      </main>
    </div>
  );
}

async function clearLeavingNote(userId: string) {
  try {
    const { error } = await createAdminClient().auth.admin.updateUserById(userId, {
      app_metadata: { deletion_scheduled_for: null },
    });
    if (error) safeError("account.leaving.clear", error, "");
  } catch (err) {
    safeError("account.leaving.clear", err, "");
  }
}
