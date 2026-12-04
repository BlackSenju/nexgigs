import Link from "next/link";
import { cn } from "@/lib/utils";
import { ConnectedN } from "./connected-n";

/** The NexGigs logo: the Connected N, then the NexGigs wordmark. */
export function BrandLink({ href = "/", className }: { href?: string; className?: string }) {
  return (
    <Link href={href} aria-label="NexGigs home" className={cn("inline-flex shrink-0 items-center gap-2.5 rounded-md", className)}>
      <ConnectedN className="h-7 w-7" />
      <span className="text-xl font-extrabold tracking-[-0.04em] text-foreground">NexGigs</span>
    </Link>
  );
}
