// Distance is only ever shown as a band. An exact figure, combined with a
// second listing or a map, can narrow down where someone lives; a band says
// "close enough to pick up" without that.

const BANDS: readonly { below: number; label: string }[] = [
  { below: 1, label: "Under 1 mi" },
  { below: 3, label: "1–3 mi" },
  { below: 5, label: "3–5 mi" },
  { below: 10, label: "5–10 mi" },
  { below: 25, label: "10–25 mi" },
  { below: 50, label: "25–50 mi" },
];

const FARTHEST = "50+ mi";

const isDistance = (miles: unknown): miles is number =>
  typeof miles === "number" && Number.isFinite(miles) && miles >= 0;

/**
 * The band a distance falls in, or null when the distance isn't known.
 * Never returns a made-up band: unknown stays unknown.
 */
export function distanceBand(miles: number | null | undefined): string | null {
  if (!isDistance(miles)) return null;
  return BANDS.find((band) => miles < band.below)?.label ?? FARTHEST;
}

/**
 * Which band a distance is in, nearest first, for sorting. Unknown distances
 * sort last. Sorting by band keeps list order from revealing more than the
 * band shown.
 */
export function distanceBandIndex(miles: number | null | undefined): number {
  if (!isDistance(miles)) return Number.MAX_SAFE_INTEGER;
  const index = BANDS.findIndex((band) => miles < band.below);
  return index === -1 ? BANDS.length : index;
}
