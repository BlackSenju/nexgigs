import type { Metadata } from "next";
import Link from "next/link";
import { UnsubscribeButton } from "@/components/unsubscribe-button";
import { stopMarketingEmails } from "@/lib/actions/email-preferences";

export const metadata: Metadata = {
  title: "Unsubscribe | NexGigs",
  robots: { index: false, follow: false },
};

/**
 * Where the "Unsubscribe" link in the gig-match and weekly emails lands. It asks for a press
 * instead of stopping on page load, so email scanners that open every link
 * don't unsubscribe people by accident.
 */
export default function UnsubscribePage({ searchParams }: { searchParams: { t?: string | string[] } }) {
  const token = Array.isArray(searchParams.t) ? searchParams.t[0] : searchParams.t;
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
      <div className="max-w-md mx-auto px-4 py-16 text-center">
        <h1 className="text-2xl font-black text-foreground">Stop these emails?</h1>
        <p className="mt-3 text-sm text-zinc-400 leading-relaxed">
          We&apos;ll stop the gig matches and weekly news. You&apos;ll still get emails about your own gigs, orders, messages and account.
        </p>
        <div className="mt-8">
          <UnsubscribeButton token={token ?? ""} action={stopMarketingEmails} done="Done. No more gig matches or weekly news. You can turn them back on in Settings." />
        </div>
      </div>
    </div>
  );
}
