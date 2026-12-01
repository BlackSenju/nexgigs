import {
  CONDITIONS, REFUND_OPTIONS, isSessionType, priceSuffix,
  type ListingTypeConfig, type SellForm,
} from "./sell-config";

type Row = [label: string, value: string];

const words = (value: string) => value.replace(/_/g, " ");
const capitalize = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);
const row = (show: unknown, label: string, value: string): Row[] => (show ? [[label, value]] : []);

/** Everything the seller entered, as label and value pairs, in the order they filled it in. */
function reviewRows(form: SellForm, typeConfig: ListingTypeConfig): Row[] {
  const isProduct = form.listingType === "product";
  const packagePrices = [form.priceBasic, form.priceStandard, form.pricePremium]
    .filter(Boolean)
    .map((price) => `$${price}`)
    .join(" / ");

  return [
    ["Type", typeConfig.label],
    ["Title", form.title],
    ["Category", form.category],
    ["Price", `$${form.price || "0"}${priceSuffix(form)}`],
    ...row(form.sessionDuration, "Duration", `${form.sessionDuration} min`),
    ...row(form.sessionFormat && isSessionType(form.listingType), "Session format", capitalize(words(form.sessionFormat))),
    ...row(form.groupMaxSize, "Max group", form.groupMaxSize),
    ...row(isProduct, "Condition", CONDITIONS.find((c) => c.value === form.condition)?.label ?? capitalize(words(form.condition))),
    ...row(form.sizes, "Sizes", form.sizes.split(",").join(", ")),
    ...row(form.colors, "Colors", form.colors),
    ...row(form.customOptions, "Options", form.customOptions),
    ...row(packagePrices, isProduct ? "Bundles" : "Packages", packagePrices),
    ...row(form.pricingModel !== "flat", "Pricing", capitalize(words(form.pricingModel))),
    ...row(form.fileFormat, "File format", form.fileFormat),
    ...row(form.quantityAvailable, "Quantity", `${form.quantityAvailable}${form.madeToOrder ? " (made to order)" : ""}`),
    ...row(form.sessionsIncluded, "Sessions", `${form.sessionsIncluded} per ${form.recurringInterval || "package"}`),
    ...row(form.availableDays, "Available", `${form.availableDays.split(",").join(", ")} ${form.availableHours}`.trim()),
    ...row(form.eventDate, "Date", `${form.eventDate} ${form.eventTime}`.trim()),
    ...row(form.locationDetails, "Location", form.locationDetails),
    ...row(form.cancellationPolicy !== "flexible", "Cancellation", capitalize(form.cancellationPolicy)),
    ...row(form.trialSession, "Trial", "Free first session"),
    ["Refund", REFUND_OPTIONS.find((option) => option.value === form.refundPolicy)?.label ?? ""],
  ];
}

/** The listing as a definition list, read through once before publishing. */
export function ReviewSummary({ form, typeConfig }: { form: SellForm; typeConfig: ListingTypeConfig }) {
  return (
    <dl className="divide-y divide-line rounded-card border border-line bg-card">
      {reviewRows(form, typeConfig).map(([label, value]) => (
        <div key={label} className="flex items-baseline justify-between gap-6 px-4 py-3 text-sm">
          <dt className="shrink-0 text-fg-muted">{label}</dt>
          <dd className="min-w-0 break-words text-right font-medium text-foreground">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
