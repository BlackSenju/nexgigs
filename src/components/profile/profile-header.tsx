import { type ReactNode } from "react";
import { CheckCircle, ShieldCheck } from "lucide-react";
import { ProfileBanner } from "@/components/profile/profile-banner";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { DistanceBand } from "@/components/ui/distance-band";
import { FounderBadge } from "@/components/ui/founder-badge";
import { hostedImage } from "@/lib/profile-images";

interface ProfileHeaderProps {
  userId: string | null;
  firstName: string;
  lastInitial: string;
  avatarUrl: string | null;
  /** Shown only when the member uploaded one; there is no placeholder banner. */
  bannerUrl: string | null;
  /** The public city and state. */
  place: string;
  /** An icon button at the end of the row, e.g. the settings gear. */
  action?: ReactNode;
}

/** The top of a profile: photo, name and place in one compact row. */
export function ProfileHeader({
  userId, firstName, lastInitial, avatarUrl, bannerUrl, place, action,
}: ProfileHeaderProps) {
  // No uploaded picture means no banner at all, not an empty coloured block.
  const hasBanner = hostedImage(bannerUrl) !== null;
  return (
    <header>
      {hasBanner && <ProfileBanner url={bannerUrl} className="mb-4 rounded-card" />}
      <div className="flex items-center gap-4">
        <Avatar src={avatarUrl} firstName={firstName} lastInitial={lastInitial} size="xl" className="shrink-0" />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-xl font-bold tracking-tight text-foreground sm:text-2xl">
            {firstName} {lastInitial}.
          </h1>
          <div className="mt-1 flex flex-col items-start gap-1.5">
            <DistanceBand miles={null} place={place} className="max-w-full text-sm" />
            <FounderBadge userId={userId} size="md" />
          </div>
        </div>
        {action}
      </div>
    </header>
  );
}

interface ProfileBadgesProps {
  identityVerified: boolean;
  backgroundChecked: boolean;
  /** The member's paid plan, named as the plan it is. */
  planLabel: string | null;
}

/** Checks the member has passed, and their plan. Renders nothing when there are none. */
export function ProfileBadges({ identityVerified, backgroundChecked, planLabel }: ProfileBadgesProps) {
  if (!identityVerified && !backgroundChecked && !planLabel) return null;
  return (
    <ul className="flex flex-wrap gap-2">
      {identityVerified && (
        <li><Badge tone="success"><ShieldCheck aria-hidden="true" className="h-3 w-3" /> ID verified</Badge></li>
      )}
      {backgroundChecked && (
        <li><Badge tone="success"><CheckCircle aria-hidden="true" className="h-3 w-3" /> Background checked</Badge></li>
      )}
      {planLabel && <li><Badge>{planLabel}</Badge></li>}
    </ul>
  );
}
