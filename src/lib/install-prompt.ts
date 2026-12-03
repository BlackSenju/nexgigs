// Where the "Get the NexGigs App" card would sit on top of the page's own
// controls. The card is pinned to the bottom of the screen, the same spot
// as the chat's message box and a gig's Apply bar.

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

const PAGES_WITH_A_BOTTOM_BAR: readonly RegExp[] = [
  /^\/messages\/?$/,
  new RegExp(`^/jobs/${UUID}/?$`, "i"),
];

/** True on pages where the install card would cover what people are there to use. */
export function installPromptCoversPage(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  return PAGES_WITH_A_BOTTOM_BAR.some((page) => page.test(pathname));
}
