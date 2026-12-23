// "High demand near you": who gets it is decided in the database
// (nexgigs_demand_due); this turns those rows into one message each.

export interface DemandRow {
  user_id: string;
  category: string;
  gigs: number;
}

export interface MemberDemand {
  userId: string;
  categories: { category: string; gigs: number }[];
}

/** One entry per member, busiest category first. */
export function byMember(rows: readonly DemandRow[]): MemberDemand[] {
  const members = new Map<string, MemberDemand["categories"]>();
  for (const { user_id, category, gigs } of rows) {
    members.set(user_id, [...(members.get(user_id) ?? []), { category, gigs }]);
  }
  return Array.from(members, ([userId, categories]) => ({
    userId,
    categories: [...categories].sort((a, b) => b.gigs - a.gigs || a.category.localeCompare(b.category)),
  }));
}

/** Names up to three categories, so a member with many skills still gets one short line. */
export function demandMessage(categories: MemberDemand["categories"]): { title: string; body: string; link: string } {
  const named = categories.slice(0, 3).map(({ category, gigs }) => `${gigs} ${category}`);
  const list = named.length > 1 ? `${named.slice(0, -1).join(", ")} and ${named[named.length - 1]}` : named[0];
  return {
    title: "High demand near you",
    body: `${list} gigs near you have fewer than 3 applicants. Get your bid in early.`,
    link: categories.length === 1 ? `/jobs?category=${encodeURIComponent(categories[0].category)}` : "/jobs",
  };
}
