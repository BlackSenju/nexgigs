import Link from "next/link";
import { BrandLink } from "@/components/layout/brand-link";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <header className="border-b border-line">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-5 sm:px-8">
          <BrandLink />
          <Link href="/contact" className="rounded text-sm font-medium text-zinc-300 hover:text-white">
            Get help
          </Link>
        </div>
      </header>
      <div className="mx-auto grid w-full max-w-7xl flex-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <aside className="relative m-6 hidden overflow-hidden rounded-card bg-card lg:block" aria-label="NexGigs in Milwaukee">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/media/milwaukee-public-market.jpg" alt="" className="absolute inset-0 h-full w-full object-cover" />
          <div className="absolute inset-0 bg-gradient-to-t from-black via-black/55 to-black/10" />
          <div className="relative flex h-full min-h-[34rem] flex-col justify-end p-10 xl:p-12">
            <p className="text-sm font-semibold text-zinc-300">Milwaukee, Wisconsin</p>
            <p className="mt-4 max-w-md text-5xl font-extrabold leading-[1.05] tracking-[-0.045em] text-white xl:text-6xl">
              Your city.<br />Your skill.<br />Your money.
            </p>
            <p className="mt-5 text-xs text-zinc-300">
              <Link href="https://commons.wikimedia.org/wiki/File:Milwaukee_Public_Market_Interior.jpg" className="underline underline-offset-2">Photo by Jeramey Jannene</Link>
              {" · "}
              <Link href="https://creativecommons.org/licenses/by/2.0/" className="underline underline-offset-2">CC BY 2.0</Link>
              {" · Cropped"}
            </p>
          </div>
        </aside>
        <main className="flex items-center justify-center px-5 py-10 sm:px-8 sm:py-14 lg:px-12">
          <div className="w-full max-w-md">{children}</div>
        </main>
      </div>
      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-7xl flex-wrap gap-x-6 gap-y-2 px-5 py-4 text-sm text-zinc-400 sm:px-8">
          <Link href="/terms" className="rounded hover:text-white">Terms</Link>
          <Link href="/privacy" className="rounded hover:text-white">Privacy</Link>
          <Link href="/contact" className="rounded hover:text-white">Contact</Link>
        </div>
      </footer>
    </div>
  );
}
