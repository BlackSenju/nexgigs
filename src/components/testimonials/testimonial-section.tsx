import { Avatar } from "@/components/ui/avatar";
import { Stars } from "@/components/ui/stars";
import { displayName, ROLE_LABELS, type PublicTestimonial } from "@/lib/testimonials";
import { approvedTestimonials } from "@/lib/testimonials-feed";
import { cn } from "@/lib/utils";

function TestimonialCard({ testimonial: t }: { testimonial: PublicTestimonial }) {
  return (
    <figure className="flex h-full flex-col gap-3 rounded-card border border-line bg-card p-5 shadow-card">
      <Stars rating={t.rating} />
      <blockquote className="flex-1 break-words text-sm leading-6 text-foreground">{t.quote}</blockquote>
      <figcaption className="flex items-center gap-3">
        <Avatar src={t.photo} firstName={t.firstName} lastInitial={t.lastInitial ?? undefined} size="sm" />
        <span className="min-w-0 text-sm">
          <span className="block truncate font-medium text-foreground">{displayName(t.firstName, t.lastInitial)}</span>
          <span className="block text-xs text-fg-muted">{ROLE_LABELS[t.role]} on NexGigs</span>
        </span>
      </figcaption>
    </figure>
  );
}

/**
 * Approved testimonials, or nothing at all until there is one. Says that
 * NexGigs picks them, because it does.
 */
export async function TestimonialSection({ id, className }: { id: string; className?: string }) {
  const testimonials = await approvedTestimonials();
  if (testimonials.length === 0) return null;
  return (
    <section aria-labelledby={id} className={className}>
      <h2 id={id} className="section-title">What members say</h2>
      <p className="mb-4 mt-1 text-sm text-fg-muted">
        From members who&apos;ve finished a gig or a shop order. NexGigs chooses which ones to show.
      </p>
      <ul className={cn("grid gap-3", testimonials.length > 1 && "sm:grid-cols-2", testimonials.length > 2 && "lg:grid-cols-3")}>
        {testimonials.map((t, index) => <li key={index}><TestimonialCard testimonial={t} /></li>)}
      </ul>
    </section>
  );
}
