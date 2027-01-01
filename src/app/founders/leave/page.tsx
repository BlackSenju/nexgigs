import type { Metadata } from "next";
import Link from "next/link";
import { UnsubscribeButton } from "@/components/unsubscribe-button";
import { leaveFounderEmails } from "@/lib/actions/founders";

export const metadata: Metadata = {
  title: "Stop founder emails | NexGigs",
  robots: { index: false, follow: false },
};

/**
 * Where the "Unsubscribe" link in founder emails lands. It asks for a press
 * instead of stopping on page load, so email scanners that open every link
 * don't unsubscribe people by accident.
 */
export default async function LeaveFoundersPage({ searchParams }: { searchParams: Promise<{ t?: string | string[] }> }) {
  const { t } = await searchParams;
  const token = Array.isArray(t) ? t[0] : t;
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
        <h1 className="text-2xl font-black text-foreground">Stop founder emails?</h1>
        <p className="mt-3 text-sm text-zinc-400 leading-relaxed">
          We&apos;ll stop emailing you about the NexGigs launch. Your founding spot stays saved.
        </p>
        <div className="mt-8">
          <UnsubscribeButton token={token ?? ""} action={leaveFounderEmails} done="Done. You won't get more founder emails." />
        </div>
      </div>
    </div>
  );
}
