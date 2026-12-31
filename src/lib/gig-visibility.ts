/**
 * Who may open a gig's page. A removed gig keeps its row, because hires,
 * payments and reviews hang off it, but its words and photos may be the
 * reason it was removed. So only the people it belongs to still see it.
 */
export function canOpenGig(gig: { status: string | null }, viewer: { isPoster: boolean; applied: boolean }): boolean {
  return gig.status !== "cancelled" || viewer.isPoster || viewer.applied;
}
