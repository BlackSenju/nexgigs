export interface PhotosSectionProps {
  photos: string[] | null;
  /** Used in each photo's alt text. */
  businessName?: string;
}

export function PhotosSection({ photos, businessName }: PhotosSectionProps) {
  if (!photos || photos.length === 0) return null;

  return (
    <section aria-labelledby="store-photos-heading">
      <h2 id="store-photos-heading" className="section-title">Photos</h2>

      <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
        {photos.map((url, i) => (
          <li
            key={url}
            className="aspect-square overflow-hidden rounded-card border border-line bg-surface-raised"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={url}
              alt={businessName ? `Photo ${i + 1} from ${businessName}` : `Photo ${i + 1}`}
              loading="lazy"
              decoding="async"
              className="h-full w-full object-cover"
            />
          </li>
        ))}
      </ul>
    </section>
  );
}
