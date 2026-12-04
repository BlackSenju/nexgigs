import { cn } from "@/lib/utils";
import { hostedImage } from "@/lib/profile-images";

/**
 * The wide picture across the top of a profile, business page or shop. With
 * no banner, or a link the app doesn't host, it shows the NexGigs gradient.
 */
export function ProfileBanner({ url, className }: { url: string | null | undefined; className?: string }) {
  const src = hostedImage(url);
  return (
    <div
      className={cn(
        "aspect-[3/1] w-full overflow-hidden bg-gradient-to-br from-brand-orange/40 via-card to-background",
        className,
      )}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {src && <img src={src} alt="" className="h-full w-full object-cover" />}
    </div>
  );
}
