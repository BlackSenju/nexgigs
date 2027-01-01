import { cache } from "react";
import type { Metadata } from "next";
import { ArrowRight } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { PageContainer, PageHeader } from "@/components/ui/page-header";
import { Price } from "@/components/ui/price";
import { getStorefrontPublicView } from "@/lib/actions/storefronts";
import { PET_WASTE_PATH, PET_WASTE_STORE_SLUG, currentPlans, listPlaces } from "@/lib/pet-waste-page";
import { NOT_LISTED, pageMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

/** Read once per request, for both the metadata and the page. */
const getService = cache(async () => {
  const { view, error } = await getStorefrontPublicView(PET_WASTE_STORE_SLUG);
  const plans = view && !view.shopClosed ? currentPlans(view.packages) : [];
  return { plans, areas: view?.storefront.service_areas ?? [], failed: Boolean(error) };
});

export async function generateMetadata(): Promise<Metadata> {
  const { plans, areas, failed } = await getService();
  return {
    ...pageMetadata({
      title: "Pet waste removal and yard cleanup in Oak Creek | NexGigs",
      description: areas.length > 0
        ? `Weekly, every-two-weeks and one-time dog waste cleanup in ${listPlaces(areas)}. See prices from Pure Grounds.`
        : "Weekly, every-two-weeks and one-time dog waste cleanup from Pure Grounds. See prices.",
      path: PET_WASTE_PATH,
    }),
    // Nothing on sale: keep the page out of search until there is.
    ...(plans.length === 0 && !failed ? { robots: NOT_LISTED } : {}),
  };
}

const STEPS = [
  { title: "Pick a plan", body: "Choose a one-time visit or a regular plan above." },
  { title: "Pure Grounds cleans the yard", body: "They remove the waste, bag it and haul it away." },
  { title: "You get photos", body: "They send completion photos after the visit, so you can see it's done." },
];

const QUESTIONS = [
  { q: "Do I need to be home?", a: "No, as long as they can get into the yard. You can leave a gate unlocked or share a code." },
  { q: "What if my yard is big?", a: "Regular plan prices cover up to a quarter acre. Larger yards pay a small surcharge, set after the first visit. One-time visits are priced by yard size." },
  { q: "Do they come in winter?", a: "Yes. A major storm may move a visit by a day." },
  { q: "Is there a contract?", a: "No. You can pause or cancel a regular plan at any time. The listings are marked as no refunds, so ask before you pay if you're unsure." },
];

export default async function PetWasteRemovalPage() {
  const { plans, areas } = await getService();

  if (plans.length === 0) {
    return (
      <PageContainer>
        <PageHeader
          title="Pet waste removal isn't available right now"
          description="Nobody is offering it on NexGigs at the moment. See what other local sellers have."
        />
        <ButtonLink href="/shop">Browse the shop</ButtonLink>
      </PageContainer>
    );
  }

  return (
    <PageContainer className="space-y-10 sm:space-y-12">
      <PageHeader
        className="mb-0 sm:mb-0"
        title="Pet waste removal in Oak Creek and nearby"
        description="Pure Grounds, an independent local business on NexGigs, cleans up after your dogs so the yard is ready to use. Pick one visit or a regular plan."
        actions={<ButtonLink href={`/store/${PET_WASTE_STORE_SLUG}`} variant="outline">Visit Pure Grounds</ButtonLink>}
      />

      <section aria-labelledby="plans-heading">
        <h2 id="plans-heading" className="section-title">Plans and prices</h2>
        <ul className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {plans.map((plan) => (
            <li key={plan.listingId}>
              <Card className="flex h-full flex-col">
                <h3 className="text-base font-semibold text-foreground">{plan.name}</h3>
                <p className="mt-2">
                  {plan.from && <span className="mr-1 text-sm text-fg-muted">From</span>}
                  <Price amount={plan.price} size="lg" suffix={plan.per} />
                </p>
                <p className="mb-4 mt-2 text-sm leading-6 text-fg-muted">{plan.body}</p>
                <ButtonLink href={`/shop/${plan.listingId}`} variant="outline" className="mt-auto w-full">
                  {plan.action} {plan.action === "Book" ? "a visit" : "it"}
                  <ArrowRight aria-hidden="true" className="h-4 w-4" />
                </ButtonLink>
              </Card>
            </li>
          ))}
        </ul>
        <p className="mt-4 max-w-2xl text-sm leading-6 text-fg-muted">
          Regular plans are arranged by message: open the plan and message Pure Grounds. You need a free NexGigs account to book or message.
        </p>
      </section>

      {areas.length > 0 && (
        <section aria-labelledby="areas-heading">
          <h2 id="areas-heading" className="section-title">Where they work</h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-fg-muted">
            Pure Grounds serves {listPlaces(areas)}. Somewhere else in the Milwaukee area? Message them before you book.
          </p>
        </section>
      )}

      <section aria-labelledby="steps-heading">
        <h2 id="steps-heading" className="section-title">How it works</h2>
        <ol className="mt-4 grid gap-4 sm:grid-cols-3">
          {STEPS.map((step, i) => (
            <li key={step.title}>
              <Card className="h-full">
                <h3 className="text-base font-semibold text-foreground">{i + 1}. {step.title}</h3>
                <CardDescription>{step.body}</CardDescription>
              </Card>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="questions-heading">
        <h2 id="questions-heading" className="section-title">Common questions</h2>
        <dl className="mt-4 max-w-3xl space-y-5">
          {QUESTIONS.map(({ q, a }) => (
            <div key={q}>
              <dt className="text-base font-semibold text-foreground">{q}</dt>
              <dd className="mt-1 text-sm leading-6 text-fg-muted">{a}</dd>
            </div>
          ))}
        </dl>
      </section>

      <Card className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <CardTitle>Do you clean yards?</CardTitle>
          <CardDescription>List your service on NexGigs and set your own prices.</CardDescription>
        </div>
        <ButtonLink href="/founders" variant="outline">Join the Founding 100</ButtonLink>
      </Card>
    </PageContainer>
  );
}
