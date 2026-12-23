// What a hirer's invoice says. The amounts are the ones saved on the hire
// when it was paid, never worked out again from today's plan: the hirer paid
// the gig price plus the fee, and the gigger got the whole price.
import { DEFAULT_POSTER_FEE, serviceFeeLabel, toCents } from "@/lib/gig-payments";

export interface InvoiceHire {
  id: string;
  agreed_price: number | string | null;
  hirer_total_cents: number | null;
  poster_fee_rate: number | string | null;
  paid_at: string | null;
  completed_at: string | null;
}

export interface Invoice {
  id: string;
  number: string;
  title: string;
  category: string;
  gigger: string;
  giggerPlace: string;
  hirer: string;
  hirerPlace: string;
  priceCents: number;
  feeCents: number;
  feeLabel: string;
  totalCents: number;
  paidAt: string | null;
  completedAt: string | null;
}

export function invoiceNumber(id: string): string {
  return `INV-${id.slice(0, 8).toUpperCase()}`;
}

/** Price, fee and total. Hires from before gig payments have no total saved, and no fee was charged. */
export function invoiceAmounts(hire: InvoiceHire): Pick<Invoice, "priceCents" | "feeCents" | "feeLabel" | "totalCents"> {
  const priceCents = toCents(hire.agreed_price) ?? 0;
  const totalCents = hire.hirer_total_cents ?? priceCents;
  const feeCents = Math.max(0, totalCents - priceCents);
  const rate = Number(hire.poster_fee_rate ?? DEFAULT_POSTER_FEE);
  return {
    priceCents,
    feeCents,
    feeLabel: feeCents === 0 ? "Service fee" : serviceFeeLabel(priceCents, rate, feeCents),
    totalCents,
  };
}

/**
 * One CSV cell. Quoted, and with a leading apostrophe when it starts like a
 * formula: gig titles and names are written by members, and spreadsheets run
 * cells that start with = + - or @.
 */
export function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

const dollars = (cents: number) => (cents / 100).toFixed(2);

/** YYYY-MM-DD where the reader is, so the CSV and the invoice on screen give the same day. */
export function csvDay(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  const two = (part: number) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

export function invoicesCsv(invoices: readonly Invoice[]): string {
  const header = "Invoice #,Gig,Gigger,Gig price,Service fee,Total paid,Paid,Completed";
  const rows = invoices.map((invoice) => [
    invoice.number, csvCell(invoice.title), csvCell(invoice.gigger),
    dollars(invoice.priceCents), dollars(invoice.feeCents), dollars(invoice.totalCents),
    csvDay(invoice.paidAt), csvDay(invoice.completedAt),
  ].join(","));
  return [header, ...rows].join("\n");
}
