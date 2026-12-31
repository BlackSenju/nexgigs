// The rules for editing a gig after it is posted. Pure: the server action
// (lib/actions/gig-edit.ts) loads the gig and saves it, the edit page shows it.
//
// Nobody has applied yet: everything can change.
// Someone has applied: the category, place and pay type stay, and pay can only
// go up. Someone who applied without a bid is hired at the posted price, so
// lowering it would change a deal they already said yes to.
// Someone is being hired, or the gig is closed: nothing can change.

import { SERVICE_CATEGORIES } from "@/lib/constants";

export const GIG_DURATIONS = ["One-time", "Project", "Recurring"] as const;
export const MAX_TITLE = 150;
export const MAX_DESCRIPTION = 5000;
export const MAX_NEIGHBORHOOD = 100;
/** The most a gig payment can be (nexgigs_gig_start_hire allows 5,000,000 cents). */
export const MAX_PAY = 50_000;
export const MAX_TEAM = 100;

export const LOCKED_NOTE =
  "People have applied, so the category, place and pay type stay the same, and pay can only go up. We'll tell them what you changed.";

export type GigPay =
  | { type: "fixed"; price: number }
  | { type: "range"; min: number; max: number }
  | { type: "hourly"; rate: number }
  | { type: "open" };

export interface GigEdit {
  title: string;
  description: string;
  category: string;
  durationType: string;
  isUrgent: boolean;
  city: string;
  state: string;
  zipCode: string;
  neighborhood: string;
  isRemote: boolean;
  pay: GigPay;
  teamSize: number;
  startDate: string;
}

/** The gig columns the edit form starts from. */
export interface GigRow {
  title: string;
  description: string;
  category: string;
  duration_type: string;
  is_urgent: boolean | null;
  city: string;
  state: string;
  zip_code: string | null;
  neighborhood: string | null;
  is_remote: boolean | null;
  price: number | string | null;
  price_min: number | string | null;
  price_max: number | string | null;
  hourly_rate: number | string | null;
  team_size_needed: number | null;
  start_date: string | null;
}

/** Trimmed the same way from the database and from the form, so stray spaces never count as a change. */
const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

/** In the order the gig page shows pay (gigPayLabel), so both read a gig the same way. */
function payFromRow(row: GigRow): GigPay {
  if (row.hourly_rate) return { type: "hourly", rate: Number(row.hourly_rate) };
  if (row.price) return { type: "fixed", price: Number(row.price) };
  if (row.price_min || row.price_max) {
    return { type: "range", min: Number(row.price_min ?? 0), max: Number(row.price_max ?? 0) };
  }
  return { type: "open" };
}

export function editFromRow(row: GigRow): GigEdit {
  return {
    title: text(row.title),
    description: text(row.description),
    category: text(row.category),
    durationType: text(row.duration_type),
    isUrgent: row.is_urgent ?? false,
    city: text(row.city),
    state: text(row.state).toUpperCase(),
    zipCode: text(row.zip_code),
    neighborhood: text(row.neighborhood),
    isRemote: row.is_remote ?? false,
    pay: payFromRow(row),
    teamSize: row.team_size_needed ?? 1,
    startDate: row.start_date ?? "",
  };
}

const isPay = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value > 0 && value <= MAX_PAY;
const PAY_LIMIT = `more than $0 and up to $${MAX_PAY.toLocaleString("en-US")}`;

function readPay(input: unknown, current: GigPay): { pay: GigPay } | { error: string } {
  const pay = (typeof input === "object" && input !== null ? input : {}) as Record<string, unknown>;
  const unchanged = pay.type === current.type
    && Object.entries(current).every(([name, amount]) => pay[name] === amount);
  if (unchanged) return { pay: current };
  if (pay.type === "open") return { pay: { type: "open" } };
  if (pay.type === "fixed") {
    return isPay(pay.price) ? { pay: { type: "fixed", price: pay.price } } : { error: `Enter a price ${PAY_LIMIT}.` };
  }
  if (pay.type === "hourly") {
    return isPay(pay.rate) ? { pay: { type: "hourly", rate: pay.rate } } : { error: `Enter an hourly rate ${PAY_LIMIT}.` };
  }
  if (pay.type === "range") {
    if (!isPay(pay.min) || !isPay(pay.max)) return { error: `Enter a minimum and maximum price, ${PAY_LIMIT}.` };
    if (pay.max < pay.min) return { error: "The maximum price can't be less than the minimum." };
    return { pay: { type: "range", min: pay.min, max: pay.max } };
  }
  return { error: "Pick how you want to pay." };
}

/** A real calendar day, not before yesterday (it may still be yesterday where the poster is). */
function isUpcomingDay(value: string, now: Date): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const day = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== value) return false;
  return day.getTime() > now.getTime() - 48 * 60 * 60 * 1000;
}

/**
 * Checks what the edit form sent. Values the gig already has are always fine,
 * so an old gig can be edited without first fixing something that has since changed.
 */
export function readGigEdit(input: unknown, current: GigEdit, now: Date): { edit: GigEdit; error?: undefined } | { error: string } {
  if (typeof input !== "object" || input === null) return { error: "We couldn't read your changes. Try again." };
  const raw = input as Record<string, unknown>;
  const title = text(raw.title);
  const description = text(raw.description);
  const category = text(raw.category);
  const durationType = text(raw.durationType);
  const city = text(raw.city);
  const state = text(raw.state).toUpperCase();
  const zipCode = text(raw.zipCode);
  const startDate = text(raw.startDate);

  if (!title) return { error: "Add a title." };
  if (title.length > MAX_TITLE && title !== current.title) return { error: `Keep the title under ${MAX_TITLE} characters.` };
  if (description.length > MAX_DESCRIPTION && description !== current.description) {
    return { error: `Keep the description under ${MAX_DESCRIPTION.toLocaleString("en-US")} characters.` };
  }
  if (category !== current.category && !SERVICE_CATEGORIES.some((c) => c.name === category)) return { error: "Pick a category." };
  if (durationType !== current.durationType && !GIG_DURATIONS.some((d) => d === durationType)) return { error: "Pick a gig type." };
  if (!city && city !== current.city) return { error: "Add a city." };
  if (state !== current.state && !/^[A-Z]{2}$/.test(state)) return { error: "Pick a state." };
  if (zipCode && zipCode !== current.zipCode && !/^\d{5}$/.test(zipCode)) return { error: "Enter a 5-digit ZIP code." };
  if (startDate && startDate !== current.startDate && !isUpcomingDay(startDate, now)) {
    return { error: "Pick a start date that hasn't passed." };
  }
  const teamSize = raw.teamSize;
  if (typeof teamSize !== "number" || !Number.isInteger(teamSize) || teamSize < 1 || (teamSize > MAX_TEAM && teamSize !== current.teamSize)) {
    return { error: `Enter how many people you need, from 1 to ${MAX_TEAM}.` };
  }
  const neighborhood = text(raw.neighborhood);
  if (neighborhood.length > MAX_NEIGHBORHOOD && neighborhood !== current.neighborhood) {
    return { error: `Keep the neighborhood under ${MAX_NEIGHBORHOOD} characters.` };
  }
  const pay = readPay(raw.pay, current.pay);
  if ("error" in pay) return pay;

  return {
    edit: {
      title, description, category, durationType, city, state, zipCode, startDate, teamSize,
      neighborhood,
      isUrgent: raw.isUrgent === true,
      isRemote: raw.isRemote === true,
      pay: pay.pay,
    },
  };
}

const samePay = (a: GigPay, b: GigPay) => payAmounts(a).join() === payAmounts(b).join() && a.type === b.type;

function payAmounts(pay: GigPay): number[] {
  if (pay.type === "fixed") return [pay.price];
  if (pay.type === "hourly") return [pay.rate];
  if (pay.type === "range") return [pay.min, pay.max];
  return [];
}

const PLACE_FIELDS = ["city", "state", "zipCode", "neighborhood", "isRemote"] as const;
export const placeChanged = (from: GigEdit, to: GigEdit) => PLACE_FIELDS.some((field) => from[field] !== to[field]);

/** Why this edit can't be saved, or null if it can. */
export function refuseEdit(from: GigEdit, to: GigEdit, hasApplicants: boolean): string | null {
  if (!hasApplicants) return null;
  if (from.category !== to.category) return "People have applied, so the category can't change. Post a new gig instead.";
  if (placeChanged(from, to)) return "People have applied, so the place can't change. Post a new gig instead.";
  if (from.pay.type !== to.pay.type) return "People have applied, so the way you pay can't change. Post a new gig instead.";
  const before = payAmounts(from.pay);
  if (payAmounts(to.pay).some((amount, i) => amount < before[i])) return "People have applied, so pay can only go up.";
  return null;
}

/** What changed, in the words people see. Empty when nothing did. */
export function changedParts(from: GigEdit, to: GigEdit): string[] {
  const parts: [string, boolean][] = [
    ["title", from.title !== to.title],
    ["description", from.description !== to.description],
    ["category", from.category !== to.category],
    ["gig type", from.durationType !== to.durationType],
    ["place", placeChanged(from, to)],
    ["pay", !samePay(from.pay, to.pay)],
    ["people needed", from.teamSize !== to.teamSize],
    ["start date", from.startDate !== to.startDate],
    ["urgency", from.isUrgent !== to.isUrgent],
  ];
  return parts.filter(([, changed]) => changed).map(([name]) => name);
}

/** "title, pay and start date" */
export function listInWords(parts: string[]): string {
  if (parts.length < 2) return parts.join("");
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

/** The columns an edit writes. Every pay column is set, so an old kind of pay never stays behind. */
export function editColumns(edit: GigEdit) {
  const { pay } = edit;
  return {
    title: edit.title,
    description: edit.description,
    category: edit.category,
    duration_type: edit.durationType,
    is_urgent: edit.isUrgent,
    city: edit.city,
    state: edit.state,
    zip_code: edit.zipCode,
    neighborhood: edit.neighborhood || null,
    is_remote: edit.isRemote,
    price: pay.type === "fixed" ? pay.price : null,
    // An old gig can have only one end of its range; the missing one stays empty, not $0.
    price_min: pay.type === "range" ? pay.min || null : null,
    price_max: pay.type === "range" ? pay.max || null : null,
    hourly_rate: pay.type === "hourly" ? pay.rate : null,
    team_size_needed: edit.teamSize,
    is_team_job: edit.teamSize > 1,
    start_date: edit.startDate || null,
  };
}
