import Link from "next/link";
import type { Metadata } from "next";
import { BrandLink } from "@/components/layout/brand-link";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { NOT_LISTED } from "@/lib/seo";

export const metadata: Metadata = { title: "Sign in | NexGigs", robots: NOT_LISTED };

const QUIET_LINK = "rounded text-sm font-medium text-fg-muted transition-colors hover:text-foreground";
const CREDIT_LINK = "rounded underline underline-offset-2 hover:text-foreground";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <header className="border-b border-line">
        <div className="mx-auto flex h-16 max-w-page items-center justify-between px-4 sm:px-8">
          <BrandLink />
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Link href="/contact" className={QUIET_LINK}>
              Get help
            </Link>
          </div>
        </div>
      </header>
      <div className="mx-auto grid w-full max-w-page flex-1 lg:grid-cols-2">
        <aside
          className="relative m-6 hidden overflow-hidden rounded-card border border-line bg-card lg:block"
          aria-label="NexGigs in Milwaukee"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/media/milwaukee-public-market.jpg" alt="" className="absolute inset-0 h-full w-full object-cover" />
          {/* A flat scrim keeps the text readable over the photo. */}
          <div className="absolute inset-0 bg-background/70" />
          <div className="relative flex h-full min-h-[34rem] flex-col justify-end p-10">
            <p className="eyebrow text-fg-muted">Milwaukee, Wisconsin</p>
            <p className="mt-4 max-w-md text-4xl font-bold leading-tight tracking-tight text-foreground">
              Your city.<br />Your skill.<br />Your money.
            </p>
            <p className="mt-6 text-xs text-fg-muted">
              <Link href="https://commons.wikimedia.org/wiki/File:Milwaukee_Public_Market_Interior.jpg" className={CREDIT_LINK}>Photo by Jeramey Jannene</Link>
              {" · "}
              <Link href="https://creativecommons.org/licenses/by/2.0/" className={CREDIT_LINK}>CC BY 2.0</Link>
              {" · Cropped"}
            </p>
          </div>
        </aside>
        <main className="flex items-center justify-center px-4 py-10 sm:px-8 sm:py-16 lg:px-12">
          <div className="w-full max-w-md">{children}</div>
        </main>
      </div>
      <footer className="border-t border-line">
        <nav aria-label="Legal and support" className="mx-auto flex max-w-page flex-wrap gap-x-6 gap-y-2 px-4 py-4 sm:px-8">
          <Link href="/terms" className={QUIET_LINK}>Terms</Link>
          <Link href="/privacy" className={QUIET_LINK}>Privacy</Link>
          <Link href="/contact" className={QUIET_LINK}>Contact</Link>
        </nav>
      </footer>
    </div>
  );
}
