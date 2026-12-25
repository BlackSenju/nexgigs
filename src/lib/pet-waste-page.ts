// What the pet waste removal page says about each Pure Grounds listing. The
// price, and whether a plan is offered at all, always come from the live
// listing; only the short wording lives here.

export const PET_WASTE_PATH = "/services/pet-waste-removal";
export const PET_WASTE_STORE_SLUG = "pure-grounds";

interface PlanCopy {
  listingId: string;
  name: string;
  /** Goes before and after the price, as the listing's own title puts it. */
  from?: boolean;
  per?: string;
  body: string;
  /** Monthly plans can't go through checkout yet, so the visitor messages the seller. */
  action: "Book" | "Ask about";
}

const PLAN_COPY: PlanCopy[] = [
  {
    listingId: "568a9232-9b9f-4b46-a605-934d37fbda89",
    name: "One-time cleanup",
    from: true,
    body: "A single visit for a move, a party or a yard that got away from you. The price goes up with yard size.",
    action: "Book",
  },
  {
    listingId: "2ade1f37-fc0d-4015-81a8-242598f7b23d",
    name: "Every two weeks",
    per: "a month",
    body: "Suits dogs that spend a moderate amount of time in the yard.",
    action: "Ask about",
  },
  {
    listingId: "9227f576-e240-4466-bceb-094f39e81bce",
    name: "Weekly",
    per: "a month",
    body: "A visit every week, to keep the yard clean all month.",
    action: "Ask about",
  },
  {
    listingId: "30ec8732-a7ad-4d66-bbed-743153df420e",
    name: "Premium weekly",
    per: "a month",
    body: "Weekly visits plus priority scheduling, a text on arrival and first pick of new times after a weather delay.",
    action: "Ask about",
  },
];

export type PetWastePlan = PlanCopy & { price: number };

/** The plans on sale right now, at the price each listing shows. A listing taken down drops off the page. */
export function currentPlans(listings: Array<{ id: string; price: number }>): PetWastePlan[] {
  return PLAN_COPY.flatMap((plan) => {
    const listing = listings.find(({ id }) => id === plan.listingId);
    return listing ? [{ ...plan, price: listing.price }] : [];
  });
}

/** "Oak Creek, Franklin and Cudahy" */
export function listPlaces(places: string[]): string {
  return new Intl.ListFormat("en-US", { type: "conjunction" }).format(places).replace(", and ", " and ");
}
