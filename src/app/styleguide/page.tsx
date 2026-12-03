import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Plus, ShoppingBag } from "lucide-react";
import { BrandLink } from "@/components/layout/brand-link";
import { ListingCard, ListingGrid } from "@/components/shop/listing-card";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { DistanceBand } from "@/components/ui/distance-band";
import { EmptyState } from "@/components/ui/empty-state";
import { FeeBreakdown } from "@/components/ui/fee-breakdown";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { Price } from "@/components/ui/price";
import { Rating } from "@/components/ui/rating";
import { GigCardSkeleton, ListingCardSkeleton } from "@/components/ui/skeleton";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { InteractiveSamples } from "./interactive-samples";

export const metadata: Metadata = {
  title: "Design system · NexGigs",
  robots: { index: false, follow: false },
};

// Notes give the off-white value first, then dark. The switch in the top bar
// (top right) flips this page between the two looks.
const SWATCHES = [
  { name: "background", className: "bg-background", note: "#FAF8F5 / #0a0a0a · page" },
  { name: "card", className: "bg-card", note: "#FFFFFF / #141414 · cards" },
  { name: "surface-raised", className: "bg-surface-raised", note: "#F4F0EA / #1c1c1c · menus, bars" },
  { name: "surface-hover", className: "bg-surface-hover", note: "#ECE6DE / #262626 · hover" },
  { name: "line", className: "bg-line", note: "#E6E0D8 / #2a2a2a · hairlines" },
  { name: "line-strong", className: "bg-line-strong", note: "#948B80 / #404040 · field borders" },
  { name: "accent", className: "bg-accent", note: "#FF4D00 · primary action fill" },
  { name: "accent-hover", className: "bg-accent-hover", note: "#FF6A26 · hover fill" },
  { name: "accent-ink", className: "bg-accent-ink", note: "#C23C00 / #FF4D00 · orange text, links, focus" },
  { name: "success", className: "bg-success", note: "confirmed" },
  { name: "warning", className: "bg-warning", note: "needs attention" },
  { name: "danger", className: "bg-danger", note: "errors" },
];

// Sample content for this page only. Nothing here is shown to shoppers.
const SAMPLE_PHOTO = "/media/milwaukee-public-market.jpg";
const SAMPLE_LISTINGS = [
  {
    id: "sample-1", title: "Sample listing with a photo and every detail filled in", price: 24.5,
    imageUrl: SAMPLE_PHOTO, typeLabel: "Product", fulfillment: "Pickup or local delivery",
    place: "Milwaukee", distanceMiles: 2.2, sellerName: "Sample S.", rating: { average: 4.8, count: 12 },
  },
  {
    id: "sample-2", title: "Sample listing from a new seller", price: 60, priceSuffix: "/mo",
    imageUrl: SAMPLE_PHOTO, typeLabel: "Service", fulfillment: "In person", place: "Wauwatosa", sellerName: "Sample T.",
  },
  { id: "sample-3", title: "Sample listing without a photo", price: 15, typeLabel: "Digital", fulfillment: "Digital delivery" },
];

function Section({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-line py-10">
      <h2 className="section-title">{title}</h2>
      {note && <p className="mt-1 max-w-2xl text-sm leading-6 text-fg-muted">{note}</p>}
      <div className="mt-6">{children}</div>
    </section>
  );
}

export default function StyleguidePage() {
  // An internal reference with sample content (including a sample rating), so
  // it is never served on the live site.
  if (process.env.VERCEL_ENV === "production") notFound();

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-page px-4 py-10 sm:px-8">
        <div className="flex items-center justify-between">
          <BrandLink />
          <ThemeToggle />
        </div>
        <p className="eyebrow mt-10">Design system</p>
        <h1 className="mt-2 text-display text-foreground">One accent.<br />Photos first.</h1>
        <p className="mt-4 max-w-xl text-base leading-7 text-fg-muted">
          The parts every NexGigs screen is built from. Orange marks the one thing to do next;
          everything else stays quiet so sellers&apos; photos carry the page.
        </p>

        <Section title="Colour" note="Three surface steps, two hairlines, one accent. Orange is for the primary action, the active state and focus, never for body text.">
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
            {SWATCHES.map(({ name, className, note }) => (
              <li key={name}>
                <div className={`h-16 rounded-control border border-line ${className}`} />
                <p className="mt-2 text-sm font-medium">{name}</p>
                <p className="text-xs text-fg-subtle">{note}</p>
              </li>
            ))}
          </ul>
        </Section>

        <Section title="Type" note="Inter throughout. 12px is the smallest size anywhere.">
          <div className="space-y-4">
            <p className="text-display">Display</p>
            <p className="page-title">Page title</p>
            <p className="section-title">Section title</p>
            <p className="text-base leading-7 text-foreground">Body. Find your next gig, hire independent help, or discover what people near you make and sell.</p>
            <p className="text-sm leading-6 text-fg-muted">Secondary text, for descriptions and supporting detail.</p>
            <p className="text-xs text-fg-subtle">Caption, for metadata such as dates and counts.</p>
            <p className="eyebrow">Eyebrow label</p>
          </div>
        </Section>

        <Section title="Buttons" note="One primary button per screen. Everything else is outline or ghost.">
          <div className="flex flex-wrap items-center gap-3">
            <Button>Primary</Button>
            <Button variant="secondary">Secondary</Button>
            <Button variant="outline">Outline</Button>
            <Button variant="ghost">Ghost</Button>
            <Button variant="danger">Delete</Button>
            <Button loading>Saving</Button>
            <Button disabled>Disabled</Button>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button size="sm">Small</Button>
            <Button size="md">Medium</Button>
            <Button size="lg">Large</Button>
            <ButtonLink href="/styleguide" variant="outline"><Plus aria-hidden="true" className="h-4 w-4" /> Link as button</ButtonLink>
          </div>
        </Section>

        <Section title="Fields">
          <div className="grid max-w-2xl gap-4 sm:grid-cols-2">
            <Input id="sg-title" label="Listing title" placeholder="Hand-poured soy candle" />
            <Input id="sg-price" label="Price" defaultValue="abc" error="Enter a price in dollars, like 12.50." />
            <Select id="sg-type" label="Listing type" defaultValue="product" hint="You can change this later.">
              <option value="product">Product</option>
              <option value="service">Service</option>
            </Select>
            <Textarea id="sg-about" label="Description" placeholder="What is it, and who is it for?" rows={3} />
          </div>
        </Section>

        <Section title="Badges, price, rating, distance" note="Ratings appear only when real reviews exist. Distance is a band, never an exact figure.">
          <div className="flex flex-wrap items-center gap-3">
            <Badge>Product</Badge>
            <Badge tone="accent">New</Badge>
            <Badge tone="success">Paid</Badge>
            <Badge tone="warning">Under review</Badge>
            <Badge tone="danger">Payment failed</Badge>
          </div>
          <div className="mt-6 flex flex-wrap items-center gap-x-8 gap-y-3">
            <Price amount={24.5} />
            <Price amount={60} suffix="/hr" size="lg" />
            <Price amount={120} size="xl" />
            <Rating average={4.8} count={12} />
            <span className="text-xs text-fg-subtle">
              New seller: <Rating average={0} count={0} />(nothing shown)
            </span>
            <DistanceBand miles={2.2} place="Bay View" />
            <DistanceBand miles={31} />
          </div>
        </Section>

        <Section title="Listing cards" note="One card for the shop feed, storefronts, saved items and home rows. Sample content, shown only on this page.">
          <ListingGrid>
            {SAMPLE_LISTINGS.map((listing) => <ListingCard key={listing.id} listing={listing} headingLevel="h3" />)}
            <ListingCardSkeleton />
          </ListingGrid>
          <div className="mt-4 max-w-xl"><GigCardSkeleton /></div>
        </Section>

        <Section title="Cards and messages">
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardTitle>Card</CardTitle>
              <CardDescription>The standard container: 16px radius, hairline border, one step above the page.</CardDescription>
            </Card>
            <div className="space-y-3">
              <Notice tone="success" title="Listing published">Buyers can find it in the shop now.</Notice>
              <Notice tone="warning">This seller hasn&apos;t set up payouts yet, so checkout is off.</Notice>
              <Notice tone="danger" title="We couldn't save that">Check your connection and try again.</Notice>
              <Notice>Stripe hasn&apos;t confirmed this payment yet.</Notice>
            </div>
          </div>
        </Section>

        <Section title="Fees shown up front" note="Sellers see what they get before they publish, using the same rule checkout uses.">
          <div className="grid max-w-3xl gap-4 sm:grid-cols-2">
            <FeeBreakdown itemsCents={2500} feeBps={1000} />
            <FeeBreakdown itemsCents={2500} passThroughCents={500} passThroughLabel="Shipping" feeBps={1000} />
            <FeeBreakdown itemsCents={null} feeBps={1000} />
            <FeeBreakdown itemsCents={2500} feeBps={null} />
          </div>
        </Section>

        <Section title="Empty state" note="Honest when there is nothing to show, and it asks for the thing that would fix that.">
          <Card padding="none">
            <EmptyState
              icon={ShoppingBag}
              headingLevel="h3"
              title="Be the first in Milwaukee"
              description="Nobody has listed anything here yet. Add a listing and it shows up for shoppers nearby."
              action={<ButtonLink href="/styleguide"><Plus aria-hidden="true" className="h-4 w-4" /> Create a listing</ButtonLink>}
            />
          </Card>
        </Section>

        <Section title="Chips, dialogs and the sticky action bar">
          <InteractiveSamples />
        </Section>
      </div>
    </div>
  );
}
