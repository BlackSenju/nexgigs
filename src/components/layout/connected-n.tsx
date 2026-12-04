import { cn } from "@/lib/utils";

/**
 * The NexGigs "Connected N": an N drawn as four connected dots (owner's
 * logo, Dec 2026; source file public/icons/connected-n.svg). Drawn inline
 * so it stays sharp at any size. It takes the accent orange from the theme.
 */
export function ConnectedN({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 520 520"
      aria-hidden="true"
      focusable="false"
      className={cn("h-8 w-8 shrink-0 text-accent", className)}
    >
      <path d="M50 460V60L470 460V60" fill="none" stroke="currentColor" strokeWidth={52} strokeLinejoin="round" />
      <g fill="currentColor">
        <circle cx="50" cy="60" r="50" />
        <circle cx="50" cy="460" r="50" />
        <circle cx="470" cy="460" r="50" />
        <circle cx="470" cy="60" r="50" />
      </g>
    </svg>
  );
}
