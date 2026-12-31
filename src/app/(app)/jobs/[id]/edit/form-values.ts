import type { GigEdit, GigPay } from "@/lib/gig-edit";
import { INITIAL_FORM, type GigForm } from "../../post/form";

/** A saved gig, as the text the form's inputs hold. */
export function toForm(gig: GigEdit): GigForm {
  const { pay } = gig;
  return {
    ...INITIAL_FORM,
    title: gig.title,
    description: gig.description,
    category: gig.category,
    durationType: gig.durationType,
    isUrgent: gig.isUrgent,
    city: gig.city,
    state: gig.state,
    zipCode: gig.zipCode,
    neighborhood: gig.neighborhood,
    isRemote: gig.isRemote,
    pricingType: pay.type,
    price: pay.type === "fixed" ? String(pay.price) : "",
    // 0 means the gig was posted without that end of the range.
    priceMin: pay.type === "range" && pay.min ? String(pay.min) : "",
    priceMax: pay.type === "range" && pay.max ? String(pay.max) : "",
    hourlyRate: pay.type === "hourly" ? String(pay.rate) : "",
    teamSizeNeeded: String(gig.teamSize),
    startDate: gig.startDate,
  };
}

function toPay(form: GigForm): GigPay {
  if (form.pricingType === "fixed") return { type: "fixed", price: Number(form.price) };
  if (form.pricingType === "range") return { type: "range", min: Number(form.priceMin), max: Number(form.priceMax) };
  if (form.pricingType === "hourly") return { type: "hourly", rate: Number(form.hourlyRate) };
  return { type: "open" };
}

/**
 * Applies an update to the form. The saved ZIP code belongs to the saved city,
 * so it is cleared when the city or state changes and comes back if they do.
 */
export function applyUpdate(gig: GigEdit, form: GigForm, updates: Partial<GigForm>): GigForm {
  const next = { ...form, ...updates };
  if (updates.zipCode !== undefined || (updates.city === undefined && updates.state === undefined)) return next;
  const sameCity = next.city === gig.city && next.state === gig.state;
  if (sameCity && !next.zipCode) return { ...next, zipCode: gig.zipCode };
  if (!sameCity && next.zipCode === gig.zipCode) return { ...next, zipCode: "" };
  return next;
}

/** The form's text as an edit. The server checks every value (readGigEdit). */
export function toEdit(form: GigForm): GigEdit {
  return {
    title: form.title,
    description: form.description,
    category: form.category,
    durationType: form.durationType,
    isUrgent: form.isUrgent,
    city: form.city,
    state: form.state,
    zipCode: form.zipCode,
    neighborhood: form.neighborhood,
    isRemote: form.isRemote,
    pay: toPay(form),
    teamSize: Number(form.teamSizeNeeded),
    startDate: form.startDate,
  };
}
