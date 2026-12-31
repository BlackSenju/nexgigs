import { profileProof } from "@/lib/profile-view";
import { cn } from "@/lib/utils";

interface ProfileProofProps {
  gigsCompleted: unknown;
  averageRating: unknown;
  totalRatings: unknown;
  createdAt: string | null | undefined;
  className?: string;
}

/**
 * The numbers under a member's name. Only figures above zero are listed; a
 * member with none is "New on NexGigs" (the rules are in lib/profile-view).
 */
export function ProfileProof({ className, ...input }: ProfileProofProps) {
  const proof = profileProof(input);
  if (proof.isNew) {
    return (
      <p className={cn("rounded-control bg-surface-raised px-3 py-2 text-sm text-fg-muted", className)}>
        {proof.newLine}
      </p>
    );
  }
  if (proof.stats.length === 0) return null;
  return (
    <dl className={cn("flex divide-x divide-line text-center", className)}>
      {proof.stats.map((stat) => (
        <div key={stat.label} className="flex min-w-0 flex-1 flex-col-reverse px-2">
          <dt className="truncate text-xs text-fg-muted">{stat.label}</dt>
          <dd className="text-lg font-bold tabular-nums tracking-tight text-foreground">{stat.value}</dd>
        </div>
      ))}
    </dl>
  );
}
