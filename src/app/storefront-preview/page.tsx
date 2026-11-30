import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { getMyStorefrontPreview, type StorefrontStatus } from "@/lib/actions/storefronts";
import { StorefrontView } from "@/components/storefront/StorefrontView";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Storefront preview · NexGigs",
  robots: { index: false, follow: false },
};

const STATUS_COPY: Record<StorefrontStatus, string> = {
  draft: "Draft preview. Only you can see this page until you publish.",
  published: "Preview of your live storefront.",
  suspended: "Your storefront is under review and hidden from the public.",
};

/**
 * Owner-only preview of the caller's own storefront in any status. The editor
 * frames this page (next.config.mjs allows same-origin framing for this path
 * only), so the public /store/<slug> URL never has to show drafts.
 */
export default async function StorefrontPreviewPage() {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?redirect=/dashboard/storefront");

  const { view, error } = await getMyStorefrontPreview();
  if (error || !view) {
    return (
      <div className="min-h-screen bg-black px-4 py-12 text-center text-zinc-300">
        <p>{error ? "We couldn't load your storefront preview." : "You don't have a storefront yet."}</p>
        <Link href="/dashboard/storefront" target="_top" className="mt-3 inline-block font-semibold text-brand-orange hover:underline">
          Open the storefront editor
        </Link>
      </div>
    );
  }

  const { status, slug } = view.storefront;
  const banner = (
    <div role="status" className="border-b border-zinc-800 bg-zinc-950 px-4 py-2 text-center text-xs text-zinc-400">
      {STATUS_COPY[status]}
      {status === "published" && (
        <>
          {" "}
          <Link href={`/store/${slug}`} target="_blank" className="font-semibold text-zinc-200 hover:underline">
            Open public page
          </Link>
        </>
      )}
    </div>
  );

  return <StorefrontView view={view} isOwnerPreview banner={banner} />;
}
