// What a profile shows and in what order. No React and no imports here, so
// the rules can be tested on their own (tests/profile-layout.test.cjs).

export type ProfileStat = { label: string; value: string };

export type ProfileProof = {
  /** No finished gigs and no reviews yet. */
  isNew: boolean;
  /** Only numbers above zero, each backed by this member's own records. */
  stats: ProfileStat[];
  /** What a new member's profile says in place of numbers. */
  newLine: string | null;
};

type ProofInput = {
  gigsCompleted: unknown;
  averageRating: unknown;
  totalRatings: unknown;
  createdAt: string | null | undefined;
};

const NEW_MEMBER = "New on NexGigs";
const MAX_RATING = 5;

/** A whole number above zero, or 0 for anything else (null, text, negatives). */
function positiveCount(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) && number >= 1 ? Math.floor(number) : 0;
}

function joinedOn(createdAt: string | null | undefined): Date | null {
  if (!createdAt) return null;
  const date = new Date(createdAt);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * The line of proof under a member's name. A figure is only listed when it is
 * above zero; a member with none gets "New on NexGigs" and no numbers.
 */
export function profileProof({ gigsCompleted, averageRating, totalRatings, createdAt }: ProofInput): ProfileProof {
  const gigs = positiveCount(gigsCompleted);
  const reviews = positiveCount(totalRatings);
  const average = Number(averageRating);
  const rated = reviews > 0 && Number.isFinite(average) && average > 0;
  const joined = joinedOn(createdAt);

  if (gigs === 0 && !rated) {
    const month = joined?.toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
    return { isNew: true, stats: [], newLine: month ? `${NEW_MEMBER} · member since ${month}` : NEW_MEMBER };
  }

  const stats: ProfileStat[] = [
    ...(gigs > 0 ? [{ label: "Gigs done", value: String(gigs) }] : []),
    ...(rated
      ? [{ label: `${reviews} ${reviews === 1 ? "review" : "reviews"}`, value: Math.min(MAX_RATING, average).toFixed(1) }]
      : []),
    ...(joined ? [{ label: "Member since", value: String(joined.getUTCFullYear()) }] : []),
  ];
  return { isNew: false, stats, newLine: null };
}

/** About two lines of text on a phone. */
export const BIO_PREVIEW_CHARS = 90;

/**
 * The bio as it shows before "more" is pressed: the first paragraph, cut at a
 * word. `cut` says whether there is more to open.
 */
export function bioPreview(bio: string | null | undefined, max: number = BIO_PREVIEW_CHARS): { text: string; cut: boolean } {
  const whole = (bio ?? "").trim();
  if (!whole) return { text: "", cut: false };

  const [firstLine = "", ...rest] = whole.split(/\r?\n/);
  const line = firstLine.replace(/\s+/g, " ").trim();
  const moreBelow = rest.some((part) => part.trim() !== "");
  if (line.length <= max) return { text: line, cut: moreBelow };

  const slice = line.slice(0, max);
  const lastSpace = slice.lastIndexOf(" ");
  const kept = (lastSpace > 0 ? slice.slice(0, lastSpace) : slice).replace(/[\s,;:.]+$/, "");
  return { text: `${kept}…`, cut: true };
}

export const SKILLS_SHOWN = 3;

/** The first few skills, and how many more sit behind the "+2" chip. */
export function splitSkills<T>(skills: readonly T[], max: number = SKILLS_SHOWN): { shown: T[]; hidden: number } {
  const shown = skills.slice(0, max);
  return { shown, hidden: skills.length - shown.length };
}

export const PROFILE_TABS = ["work", "shop", "reviews"] as const;
export type ProfileTab = (typeof PROFILE_TABS)[number];

export const PROFILE_TAB_LABELS: Record<ProfileTab, string> = {
  work: "Work",
  shop: "Shop",
  reviews: "Reviews",
};

/** The tab a profile opens on: the first with something in it, else Work. */
export function firstTabWithContent(counts: Record<ProfileTab, number>): ProfileTab {
  return PROFILE_TABS.find((tab) => counts[tab] > 0) ?? "work";
}

/** The public link to a member's profile, on whichever site this is. */
export function profileShareUrl(origin: string, id: string): string {
  return `${origin.replace(/\/+$/, "")}/profile/${encodeURIComponent(id)}`;
}

// The member's subscription, named as the plan it is. Not a mark of quality.
const PLAN_LABELS: Record<string, string> = {
  pro: "Pro plan",
  elite: "Elite plan",
  business_starter: "Business plan",
  business_growth: "Business plan",
  enterprise: "Business plan",
};

/** "Pro plan" and the like for a paid tier; null for the free tier or one we don't know. */
export function planLabel(tier: string | null | undefined): string | null {
  return tier && Object.hasOwn(PLAN_LABELS, tier) ? PLAN_LABELS[tier] : null;
}
