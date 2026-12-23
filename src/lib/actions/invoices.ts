"use server";

import { createClient } from "@/lib/supabase/server";
import { invoiceAmounts, invoiceNumber, type Invoice } from "@/lib/invoices";
import { safeError } from "@/lib/safe-error";

/** Plans with invoices (see BUSINESS_PLANS in plan-features.ts). */
const INVOICE_TIERS = ["business_growth", "enterprise"];

export type InvoicesResult =
  | { ok: true; included: true; invoices: Invoice[] }
  | { ok: true; included: false }
  | { ok: false; error: string };

type Person = { first_name: string | null; last_initial: string | null; city: string | null; state: string | null };
type Hirer = Person & { business_name: string | null };

function one<T>(value: T | T[] | null): T | null {
  return Array.isArray(value) ? value[0] ?? null : value;
}

const personName = (person: Person | null) =>
  [person?.first_name, person?.last_initial ? `${person.last_initial}.` : null].filter(Boolean).join(" ") || "Former NexGigs member";
const place = (person: Person | null) => [person?.city, person?.state].filter(Boolean).join(", ");

/** The signed-in hirer's finished gigs as invoices, newest first, if their plan has them. */
export async function getMyInvoices(): Promise<InvoicesResult> {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Sign in to see your invoices." };

  const { data: sub, error: planError } = await supabase.from("nexgigs_subscriptions").select("tier")
    .eq("user_id", user.id).eq("status", "active").maybeSingle();
  const failed = "We couldn't load your invoices. Please refresh the page.";
  if (planError) return { ok: false, error: safeError("invoices.plan", planError, failed) };
  if (!INVOICE_TIERS.includes(sub?.tier ?? "")) return { ok: true, included: false };

  const { data, error } = await supabase
    .from("nexgigs_hired_jobs")
    .select(`
      id, agreed_price, hirer_total_cents, poster_fee_rate, paid_at, completed_at,
      job:nexgigs_jobs!job_id(title, category),
      gigger:nexgigs_profiles!gigger_id(first_name, last_initial, city, state),
      poster:nexgigs_profiles!poster_id(first_name, last_initial, city, state, business_name)
    `)
    .eq("poster_id", user.id)
    .in("status", ["completed", "payment_released"])
    .order("completed_at", { ascending: false });
  if (error) return { ok: false, error: safeError("invoices.list", error, failed) };

  const invoices = (data ?? []).map((hire): Invoice => {
    const job = one(hire.job as { title: string; category: string } | null);
    const gigger = one(hire.gigger as Person | null);
    const hirer = one(hire.poster as Hirer | null);
    return {
      id: hire.id,
      number: invoiceNumber(hire.id),
      title: job?.title ?? "Gig no longer listed",
      category: job?.category ?? "",
      gigger: personName(gigger),
      giggerPlace: place(gigger),
      hirer: hirer?.business_name || personName(hirer),
      hirerPlace: place(hirer),
      ...invoiceAmounts(hire),
      paidAt: hire.paid_at,
      completedAt: hire.completed_at,
    };
  });
  return { ok: true, included: true, invoices };
}
