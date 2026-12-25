import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "Local gigs in Milwaukee | NexGigs",
  description: "Browse paid local gigs in Milwaukee, from yard work and errands to events and skilled trades. Giggers keep 100% of the price they agree.",
  path: "/jobs",
});

export default function JobsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
