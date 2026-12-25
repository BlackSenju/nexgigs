import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "How NexGigs works | Hire or find gigs in Milwaukee",
  description: "How to find paid gigs or hire local help on NexGigs, step by step: posting, bids, payment through Stripe, and reviews.",
  path: "/how-it-works",
});

export default function HowItWorksLayout({ children }: { children: React.ReactNode }) {
  return children;
}
