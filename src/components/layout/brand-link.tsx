import Link from "next/link";
import { cn } from "@/lib/utils";

export function BrandLink({ href = "/", className }: { href?: string; className?: string }) {
  return (
    <Link href={href} className={cn("inline-flex shrink-0 items-center gap-2.5 rounded-md", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/icons/icon-192.png" width={32} height={32} alt="" className="rounded-md" />
      <span className="text-xl font-extrabold tracking-[-0.04em] text-foreground">
        <span className="text-brand-accent">Nex</span>Gigs
      </span>
    </Link>
  );
}
