/** Everyone starts at level 1, so the badge starts at the first level someone earned. */
export const FIRST_BADGE_LEVEL = 2;

export function showsLevelBadge(level: number | null | undefined): boolean {
  return Number(level ?? 0) >= FIRST_BADGE_LEVEL;
}

/** "Level 2 · Side Hustler" */
export function levelLabel(level: number, title: string): string {
  return `Level ${level} · ${title}`;
}
