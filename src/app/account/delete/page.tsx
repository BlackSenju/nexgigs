import type { Metadata } from "next";
import Link from "next/link";
import { CheckCircle2 } from "lucide-react";
import { DELETION_GRACE_DAYS } from "@/lib/account-deletion";

export const metadata: Metadata = {
  title: "Delete your NexGigs account | NexGigs",
  description: "How to delete your NexGigs account, what we erase, what we keep and why, and how to change your mind.",
};

const H2 = "mt-10 text-lg font-bold text-foreground";
const P = "mt-3 text-zinc-400 leading-relaxed";
const LI = "ml-5 list-disc text-zinc-400 leading-relaxed";

/**
 * The public page about deleting an account. Google Play asks for one that
 * works without the app; it is linked from Settings, the privacy policy and
 * both deletion emails.
 */
export default async function DeleteAccountInfoPage({ searchParams }: { searchParams: Promise<{ requested?: string }> }) {
  const requested = (await searchParams).requested === "1";
  return (
    <div className="min-h-screen bg-background">
      <div className="border-b border-line">
        <div className="mx-auto max-w-3xl px-4 py-6">
          <Link href="/" className="text-xl font-bold">
            <span className="text-accent-ink">Nex</span><span className="text-foreground">Gigs</span>
          </Link>
        </div>
      </div>

      <main className="mx-auto max-w-3xl px-4 py-12">
        {requested && (
          <div role="status" className="mb-10 flex gap-3 rounded-xl border border-success/30 bg-success/10 p-4">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-success" aria-hidden="true" />
            <div>
              <p className="font-semibold text-foreground">Your account is set to be deleted in {DELETION_GRACE_DAYS} days.</p>
              <p className="mt-1 text-sm text-zinc-400">
                You&apos;re signed out on every device, and we&apos;ve emailed you the date. Sign back in before then to keep it.
              </p>
            </div>
          </div>
        )}

        <h1 className="text-3xl font-bold text-foreground sm:text-4xl">Deleting your NexGigs account</h1>
        <p className={P}>
          You can delete your account whenever you like. There&apos;s a {DELETION_GRACE_DAYS}-day grace period in case you
          change your mind, and your profile, listings and shop are hidden from everyone during it.
        </p>

        <h2 className={H2}>How to delete it</h2>
        <ol className="mt-3 space-y-1">
          <li className="ml-5 list-decimal text-zinc-400">
            <Link href="/login?redirect=/settings/account" className="text-accent-ink hover:underline">Sign in</Link>{" "}
            on the website or in the app.
          </li>
          <li className="ml-5 list-decimal text-zinc-400">Go to <strong className="text-foreground">Settings → Account and data</strong>.</li>
          <li className="ml-5 list-decimal text-zinc-400">Choose <strong className="text-foreground">Delete my account</strong> and type DELETE to confirm.</li>
        </ol>
        <p className={P}>
          Can&apos;t sign in? Email <a href="mailto:support@nexgigs.com" className="text-accent-ink hover:underline">support@nexgigs.com</a>{" "}
          from the address on your account and we&apos;ll do it for you.
        </p>

        <h2 className={H2}>Before you can delete it</h2>
        <p className={P}>So nobody is left waiting on you, these have to be finished first. The delete screen lists any that apply:</p>
        <ul className="mt-3 space-y-1">
          <li className={LI}>orders you sold that haven&apos;t been handed over, or cancelled and refunded;</li>
          <li className={LI}>orders you bought that haven&apos;t reached you yet;</li>
          <li className={LI}>card disputes and refunds still going through;</li>
          <li className={LI}>gigs you hired for, or were hired for, that aren&apos;t finished and paid.</li>
        </ul>
        <p className={P}>
          Money already in your Stripe payout account stays yours: Stripe keeps paying it out to your bank. A paid
          NexGigs plan ends with the month you&apos;ve already paid for.
        </p>

        <h2 className={H2}>During the {DELETION_GRACE_DAYS} days</h2>
        <ul className="mt-3 space-y-1">
          <li className={LI}>Your profile, gigs, listings and shop are hidden, and your shop takes no new orders.</li>
          <li className={LI}>You&apos;re signed out everywhere.</li>
          <li className={LI}>Sign back in and choose <strong className="text-foreground">Keep my account</strong> to undo it. Everything comes back as it was.</li>
        </ul>

        <h2 className={H2}>What we erase</h2>
        <p className={P}>
          After {DELETION_GRACE_DAYS} days we erase your name, photos, bio, location, contact details, skills, portfolio,
          saved gigs and favorites, alerts and notifications, your testimonial if you wrote one, your shop and its pickup spots, and your sign-in. Gigs
          still looking for someone are closed and your listings are taken down.
        </p>

        <h2 className={H2}>What we keep, and why</h2>
        <p className={P}>
          Some records involve other people or the law requires us to keep them. These stay, but your name is replaced
          with “Former NexGigs member”:
        </p>
        <ul className="mt-3 space-y-1">
          <li className={LI}>orders, payments, refunds and payouts, for tax and chargeback rules (usually seven years);</li>
          <li className={LI}>reviews you wrote about other members, because they earned them;</li>
          <li className={LI}>messages you sent, in the other person&apos;s inbox;</li>
          <li className={LI}>safety reports and moderation records, to prevent fraud and repeat abuse.</li>
        </ul>
        <p className={P}>
          Reviews other people wrote about your shop leave public view along with it.
        </p>

        <h2 className={H2}>Just want a break?</h2>
        <p className={P}>
          You don&apos;t have to delete anything. <strong className="text-foreground">Close my shop</strong>, in the same settings
          page, stops new orders and takes your listings out of search. Your shop page stays up saying it&apos;s closed, your
          reviews are kept, and you can reopen any time.
        </p>

        <p className="mt-12 text-sm text-zinc-500">
          See also our <Link href="/privacy" className="underline hover:text-zinc-300">privacy policy</Link>.
        </p>
      </main>
    </div>
  );
}
