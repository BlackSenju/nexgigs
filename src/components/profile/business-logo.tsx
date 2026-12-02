import { Building2 } from "lucide-react";
import { hostedImage } from "@/lib/profile-images";
import { cn } from "@/lib/utils";

const SIZES = { md: "h-16 w-16", xl: "h-20 w-20" } as const;

/** A business's square logo, or a building icon until it has one. */
export function BusinessLogo({
  url, name, size = "xl", className,
}: { url: string | null | undefined; name: string; size?: keyof typeof SIZES; className?: string }) {
  const src = hostedImage(url);
  return (
    <div
      className={cn(
        "flex shrink-0 items-center justify-center overflow-hidden rounded-xl border border-line-strong bg-zinc-800",
        SIZES[size],
        className,
      )}
    >
      {src
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={src} alt={`${name} logo`} className="h-full w-full object-cover" />
        : <Building2 aria-hidden="true" className="h-1/2 w-1/2 text-zinc-500" />}
    </div>
  );
}
