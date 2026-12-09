import type { Metadata } from "next";
import { BrandLink } from "@/components/layout/brand-link";
import { normalizeSignupSource } from "@/lib/founders";
import { FeatureForm } from "./feature-form";

export const metadata: Metadata = {
  title: "Get featured | NexGigs",
  description: "Behind the Business: a short video about you and your business, on the NexGigs YouTube channel. Free.",
  openGraph: {
    title: "We'd like to feature your business",
    description: "Behind the Business: a short video about you and your business, on the NexGigs YouTube channel.",
    url: "https://nexgigs.com/feature",
  },
};

/** The same three steps as the printed cards and flyers. */
const STEPS = [
  "We visit for about an hour.",
  "You show us around and answer a few questions.",
  "You see the video before it goes up.",
] as const;

type Param = string | string[] | undefined;
const first = (value: Param) => (Array.isArray(value) ? value[0] : value);

export default function FeaturePage({ searchParams }: {
  searchParams: { src?: Param; utm_source?: Param };
}) {
  // ?src= on our own links (cards, flyers, postcards, videos); utm_source on ads and scheduled posts.
  const source = normalizeSignupSource(first(searchParams.src) ?? first(searchParams.utm_source)) ?? undefined;

  return (
    <div className="min-h-screen bg-background">
      <div className="border-b border-line">
        <div className="max-w-4xl mx-auto px-4 py-6">
          <BrandLink />
        </div>
      </div>

      <div className="max-w-4xl mx-auto px-4 py-10 sm:py-14 grid gap-10 md:grid-cols-2">
        <div>
          <span className="inline-block text-xs font-medium text-accent-ink bg-accent/10 px-3 py-1 rounded-full">
            Behind the Business
          </span>
          <h1 className="mt-4 text-3xl sm:text-4xl font-black text-foreground">
            We&apos;d like to feature your business.
          </h1>
          <p className="mt-3 text-fg-muted leading-relaxed">
            A short video about you and your business, on the NexGigs YouTube channel.
          </p>

          <h2 className="mt-8 text-sm font-bold text-foreground">How it works</h2>
          <ol className="mt-3 space-y-3">
            {STEPS.map((step, i) => (
              <li key={step} className="flex gap-3">
                <span className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-accent text-xs font-bold text-accent-fg">
                  {i + 1}
                </span>
                <span className="text-sm text-foreground leading-6">{step}</span>
              </li>
            ))}
          </ol>

          <h2 className="mt-8 text-sm font-bold text-foreground">What it costs</h2>
          <p className="mt-2 text-sm text-foreground leading-relaxed">
            Nothing. You don&apos;t pay us. We don&apos;t pay you.
          </p>
        </div>

        <div className="p-6 rounded-card bg-card border border-line shadow-card h-fit">
          <FeatureForm source={source} />
        </div>
      </div>
    </div>
  );
}
