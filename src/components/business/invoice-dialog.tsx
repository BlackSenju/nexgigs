"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";
import { Printer, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatCents } from "@/lib/gig-payments";
import type { Invoice } from "@/lib/invoices";

export function formatInvoiceDate(iso: string | null): string {
  if (!iso) return "Not on record";
  return new Date(iso).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
}

const LABEL = "text-xs font-medium text-fg-muted print:text-gray-500";
const STRONG = "text-sm font-semibold text-foreground print:text-black";

function Party({ label, name, place }: { label: string; name: string; place: string }) {
  return (
    <div>
      <p className={LABEL}>{label}</p>
      <p className={STRONG}>{name}</p>
      {place && <p className={LABEL}>{place}</p>}
    </div>
  );
}

function Amount({ label, cents }: { label: string; cents: number }) {
  return (
    <div className="flex justify-between gap-4 text-sm text-fg-muted print:text-gray-600">
      <dt>{label}</dt>
      <dd className="tabular-nums">{formatCents(cents)}</dd>
    </div>
  );
}

/**
 * One invoice, ready to print: who paid, who did the work, and what was paid.
 * It sits directly in <body> so globals.css can leave the rest of the page
 * out of the printout.
 */
export function InvoiceDialog({ invoice, onClose }: { invoice: Invoice; onClose: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return createPortal(
    <div data-print-root className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 print:static print:bg-transparent print:p-0">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="invoice-title"
        className="relative max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-card border border-line bg-card p-6 print:max-h-none print:max-w-none print:rounded-none print:border-none print:bg-white"
      >
        <button
          type="button"
          onClick={onClose}
          autoFocus
          aria-label="Close invoice"
          className="absolute right-4 top-4 rounded text-fg-muted hover:text-foreground print:hidden"
        >
          <X aria-hidden="true" className="h-5 w-5" />
        </button>

        <h2 id="invoice-title" className="text-xl font-bold text-foreground print:text-black">Invoice</h2>
        <p className={LABEL}>{invoice.number}</p>

        <div className="mt-6 grid grid-cols-2 gap-4">
          <Party label="Billed to" name={invoice.hirer} place={invoice.hirerPlace} />
          <Party label="Work done by" name={invoice.gigger} place={invoice.giggerPlace} />
        </div>

        <div className="mt-6">
          <p className={LABEL}>Gig</p>
          <p className={STRONG}>{invoice.title}</p>
          {invoice.category && <p className={LABEL}>{invoice.category}</p>}
        </div>

        <dl className="mt-6 space-y-2">
          <Amount label={`Gig price, paid to ${invoice.gigger}`} cents={invoice.priceCents} />
          <Amount label={`${invoice.feeLabel}, paid to NexGigs`} cents={invoice.feeCents} />
          <div className="flex justify-between gap-4 border-t border-line-strong pt-2 text-base font-bold text-foreground print:border-gray-300 print:text-black">
            <dt>Total paid</dt>
            <dd className="tabular-nums">{formatCents(invoice.totalCents)}</dd>
          </div>
        </dl>

        <p className={`mt-6 ${LABEL}`}>
          {invoice.paidAt && <>Paid {formatInvoiceDate(invoice.paidAt)}. </>}
          Completed {formatInvoiceDate(invoice.completedAt)}.
        </p>

        <Button className="mt-6 w-full print:hidden" onClick={() => window.print()}>
          <Printer aria-hidden="true" className="h-4 w-4" /> Print
        </Button>
      </div>
    </div>,
    document.body,
  );
}
