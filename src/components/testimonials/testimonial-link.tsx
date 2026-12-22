import Link from "next/link";
import { TESTIMONIAL_PATH } from "@/lib/testimonials";

/** Asked of everyone who left a review, whatever they rated it. */
export function TestimonialLink() {
  return (
    <p className="text-sm text-fg-muted">
      How is NexGigs itself working for you?{" "}
      <Link href={TESTIMONIAL_PATH} className="font-medium text-foreground underline underline-offset-2">Tell us in a testimonial</Link>
    </p>
  );
}
