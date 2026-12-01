// Options, copy and the form shape for the create-a-listing wizard.
import { BookOpen, Calendar, FileText, Package, Repeat, type LucideIcon } from "lucide-react";

export interface Option {
  value: string;
  label: string;
  description?: string;
}

export interface ListingTypeConfig {
  key: string;
  label: string;
  desc: string;
  icon: LucideIcon;
  hint: string;
  titlePlaceholder: string;
  descPlaceholder: string;
}

export const LISTING_TYPES: ListingTypeConfig[] = [
  {
    key: "digital",
    label: "Digital Product",
    desc: "Files, templates, guides, ebooks, beat packs, presets",
    icon: FileText,
    hint: "Files, templates and guides. Nothing to ship.",
    titlePlaceholder: "e.g. Logo Template Pack, Beat Pack Vol. 1, Photography Presets",
    descPlaceholder: "What's included? How many files? What format (PDF, MP3, PSD, etc.)? What will the buyer be able to do with it?",
  },
  {
    key: "product",
    label: "Physical Product",
    desc: "Handmade items, custom goods, art, crafts, clothing",
    icon: Package,
    hint: "Sell physical items with shipping or local meetup.",
    titlePlaceholder: "e.g. Custom Resin Art, Handmade Candles, Printed T-Shirt",
    descPlaceholder: "Describe the item: size, materials, colors available. Is it made to order or ready to ship? How long does it take to make?",
  },
  {
    key: "service",
    label: "Service",
    desc: "Tutoring, training, consulting, coaching, lessons",
    icon: BookOpen,
    hint: "Sell your expertise by the session or package.",
    titlePlaceholder: "e.g. Python Tutoring, Personal Training, Tax Consulting",
    descPlaceholder: "What will the client learn or gain? What's your experience/qualifications? What should they bring or prepare?",
  },
  {
    key: "experience",
    label: "Experience",
    desc: "Workshops, group classes, events, bootcamps",
    icon: Calendar,
    hint: "Host group sessions that multiple people can join.",
    titlePlaceholder: "e.g. Beginner Pottery Workshop, Fitness Bootcamp, Cooking Class",
    descPlaceholder: "What will attendees do? What skill level is required? What's provided (materials, equipment)? Where does it take place?",
  },
  {
    key: "subscription",
    label: "Subscription",
    desc: "Weekly/monthly recurring service or content",
    icon: Repeat,
    hint: "A service or content you provide every week, two weeks or month.",
    titlePlaceholder: "e.g. Weekly Meal Prep, Monthly Lawn Care, Biweekly Coaching Sessions",
    descPlaceholder: "What does the client get each billing cycle? How often do you deliver? What's included vs. extra? Can they pause or cancel anytime?",
  },
];

export const REFUND_OPTIONS: Option[] = [
  { value: "no_refunds", label: "No refunds" },
  { value: "24_hours", label: "24-hour refund window" },
  { value: "7_days", label: "7-day refund window" },
  { value: "30_days", label: "30-day refund window" },
];

export const SESSION_FORMATS: Option[] = [
  { value: "in_person", label: "In-person only" },
  { value: "video", label: "Video call only" },
  { value: "both", label: "Both (in-person & video)" },
];

export const CONDITIONS: Option[] = [
  { value: "new", label: "New" },
  { value: "like_new", label: "Like New" },
  { value: "good", label: "Good" },
  { value: "fair", label: "Fair" },
];

export const DURATION_OPTIONS: Option[] = [
  { value: "15", label: "15 min" },
  { value: "30", label: "30 min" },
  { value: "45", label: "45 min" },
  { value: "60", label: "1 hour" },
  { value: "90", label: "1.5 hours" },
  { value: "120", label: "2 hours" },
  { value: "180", label: "3 hours" },
  { value: "240", label: "4+ hours" },
];

export const GROUP_SIZES: Option[] = ["2", "5", "10", "15", "20", "30"].map((size) => ({ value: size, label: size }));

export const BILLING_INTERVALS: Option[] = [
  { value: "weekly", label: "Weekly" },
  { value: "biweekly", label: "Every 2 weeks" },
  { value: "monthly", label: "Monthly" },
];

export const CANCELLATION_POLICIES: Option[] = [
  { value: "flexible", label: "Flexible", description: "Free to cancel up to 24 hours before" },
  { value: "moderate", label: "Moderate", description: "Free to cancel up to 48 hours before" },
  { value: "strict", label: "Strict", description: "No refunds for cancellations" },
];

export const SHIPPING_TYPES: Option[] = [
  { value: "none", label: "Local pickup" },
  { value: "shipping", label: "Shipping" },
  { value: "meetup", label: "Meetup" },
  { value: "both", label: "Ship or meetup" },
];

export const DELIVERY_METHODS: Option[] = [
  { value: "instant", label: "Instant download" },
  { value: "email", label: "Sent by email" },
  { value: "link", label: "Download link" },
];

export const PRICING_MODELS: Option[] = [
  { value: "flat", label: "Flat rate" },
  { value: "hourly", label: "Per hour" },
  { value: "per_session", label: "Per session" },
];

export const PER_PERSON_MODEL: Option = { value: "per_person", label: "Per person" };

export const WEEK_DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export const SIZE_CHOICES = ["XS", "S", "M", "L", "XL", "2XL", "3XL", "One Size"];

export const MAX_PHOTOS = 5;
export const MAX_PHOTO_BYTES = 10 * 1024 * 1024;

/** Plans that unlock package tiers, several sizes and colors, and AI pricing. */
export const PRO_TIERS = ["pro", "elite", "business_starter", "business_growth", "enterprise"];

export const INITIAL_FORM = {
  listingType: "",
  title: "",
  description: "",
  category: "",
  price: "",
  priceBasic: "",
  priceStandard: "",
  pricePremium: "",
  basicDescription: "",
  standardDescription: "",
  premiumDescription: "",
  condition: "new",
  shippingType: "none",
  shippingPrice: "",
  meetupEnabled: false,
  localDelivery: false,
  deliveryRadius: "10",
  deliveryFee: "",
  sizes: "", // comma-separated: "S,M,L,XL"
  colors: "", // comma-separated: "Black,White,Red"
  customOptions: "", // comma-separated custom variants
  sessionDuration: "",
  sessionFormat: "both",
  groupMaxSize: "",
  recurringInterval: "",
  refundPolicy: "no_refunds",
  // Pricing model: "flat", "hourly", "per_session", "per_person"
  pricingModel: "flat",
  hourlyRate: "",
  // Digital
  fileFormat: "",
  deliveryMethod: "instant", // "instant", "email", "link"
  // Physical
  quantityAvailable: "",
  madeToOrder: false,
  // Service
  sessionsIncluded: "", // number of sessions in package
  availableDays: "", // comma-separated: "Mon,Tue,Wed"
  availableHours: "", // e.g. "9am-5pm"
  cancellationPolicy: "flexible", // "flexible", "moderate", "strict"
  // Experience
  eventDate: "",
  eventTime: "",
  isRecurringEvent: false,
  locationDetails: "",
  materialsIncluded: "",
  minAttendees: "",
  // Subscription
  sessionsPerCycle: "",
  trialSession: false,
};

export type SellForm = typeof INITIAL_FORM;
export type UpdateForm = (updates: Partial<SellForm>) => void;

export interface SelectedImage {
  file: File;
  preview: string;
}

interface SuggestedPackage {
  price: number;
  description: string;
}

export interface PricingSuggestion {
  suggestedPrice: number;
  priceRange: { low: number; high: number };
  reasoning: string;
  packages?: { basic: SuggestedPackage; standard: SuggestedPackage; premium: SuggestedPackage };
  tips: string[];
  subscriptionSuggestion?: string;
}

/** True when the AI route answered with a usable suggestion rather than a refusal. */
export function isPricingSuggestion(data: unknown): data is PricingSuggestion {
  if (typeof data !== "object" || data === null) return false;
  const { suggestedPrice, priceRange, tips } = data as Partial<PricingSuggestion>;
  return typeof suggestedPrice === "number"
    && typeof priceRange?.low === "number"
    && typeof priceRange?.high === "number"
    && Array.isArray(tips);
}

/** Services, experiences and subscriptions share the session questions. */
export const isSessionType = (listingType: string) =>
  listingType === "service" || listingType === "experience" || listingType === "subscription";

/** "/monthly" after a price that repeats, otherwise nothing. */
export const priceSuffix = (form: SellForm) => (form.recurringInterval ? `/${form.recurringInterval}` : "");

/** A comma-separated field as a list, e.g. "S,M" to ["S", "M"]. */
export const splitList = (value: string) => value.split(",").filter(Boolean);
