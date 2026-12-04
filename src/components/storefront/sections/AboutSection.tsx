import { sanitizeAboutHtml } from "@/lib/sanitize";

export interface AboutSectionProps {
  aboutHtml: string | null;
  serviceAreas?: string[] | null;
}

// The seller's own formatted text. Each tag the sanitizer lets through gets a
// token-based style here; links keep the seller's brand colour.
const RICH_TEXT = [
  "mt-4 space-y-4 text-base leading-7 text-fg-muted",
  "[&_a]:text-[color:var(--sf-brand)] [&_a]:underline [&_a]:underline-offset-2",
  "[&_strong]:font-semibold [&_strong]:text-foreground [&_b]:font-semibold [&_b]:text-foreground",
  "[&_h2]:text-lg [&_h2]:font-semibold [&_h2]:text-foreground",
  "[&_h3]:text-base [&_h3]:font-semibold [&_h3]:text-foreground",
  "[&_h4]:text-base [&_h4]:font-semibold [&_h4]:text-foreground",
  "[&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6 [&_li]:mt-1",
  "[&_blockquote]:border-l-2 [&_blockquote]:border-line-strong [&_blockquote]:pl-4",
  "[&_code]:rounded [&_code]:bg-surface-raised [&_code]:px-1 [&_code]:text-sm",
  "[&_hr]:border-line",
].join(" ");

export function AboutSection({ aboutHtml, serviceAreas }: AboutSectionProps) {
  if (!aboutHtml && (!serviceAreas || serviceAreas.length === 0)) return null;

  const safe = aboutHtml ? sanitizeAboutHtml(aboutHtml) : null;

  return (
    <section aria-labelledby="store-about-heading" className="max-w-3xl">
      <h2 id="store-about-heading" className="section-title">About</h2>

      {safe && (
        <div className={RICH_TEXT} dangerouslySetInnerHTML={{ __html: safe }} />
      )}

      {serviceAreas && serviceAreas.length > 0 && (
        <div className="mt-6">
          <h3 className="eyebrow">Service area</h3>
          <ul className="mt-3 flex flex-wrap gap-2">
            {serviceAreas.map((area) => (
              <li
                key={area}
                className="rounded-full border border-line-strong bg-surface-raised px-3 py-1 text-sm text-fg-muted"
              >
                {area}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
