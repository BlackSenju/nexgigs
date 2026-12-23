"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Download, FileText, Loader2, Lock, Search } from "lucide-react";
import { InvoiceDialog, formatInvoiceDate } from "@/components/business/invoice-dialog";
import { BackButton } from "@/components/ui/back-button";
import { Button, ButtonLink } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { getMyInvoices, type InvoicesResult } from "@/lib/actions/invoices";
import { formatCents } from "@/lib/gig-payments";
import { csvDay, invoicesCsv, type Invoice } from "@/lib/invoices";

function downloadCsv(invoices: readonly Invoice[]) {
  const url = URL.createObjectURL(new Blob([invoicesCsv(invoices)], { type: "text/csv;charset=utf-8;" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `nexgigs-invoices-${csvDay(new Date().toISOString())}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export default function InvoicesPage() {
  const [result, setResult] = useState<InvoicesResult | null>(null);

  useEffect(() => {
    getMyInvoices().then(setResult, () =>
      setResult({ ok: false, error: "We couldn't load your invoices. Please refresh the page." }));
  }, []);

  if (!result) {
    return (
      <div className="mx-auto flex max-w-4xl justify-center px-4 py-20">
        <Loader2 aria-label="Loading invoices" className="h-6 w-6 animate-spin text-accent-ink" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl px-4 py-4">
      <BackButton fallbackHref="/business" />
      {!result.ok
        ? <Notice tone="danger" className="mt-4">{result.error}</Notice>
        : result.included ? <InvoiceList invoices={result.invoices} /> : <NotIncluded />}
    </div>
  );
}

function NotIncluded() {
  return (
    <div className="py-16 text-center">
      <Lock aria-hidden="true" className="mx-auto h-10 w-10 text-fg-subtle" />
      <h1 className="mt-4 text-xl font-bold text-foreground">Invoices</h1>
      <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-fg-muted">
        Print or download an invoice for every finished gig you paid for. Included with
        Business Growth and Enterprise.
      </p>
      <ButtonLink href="/subscription?tab=business" className="mt-6">See business plans</ButtonLink>
    </div>
  );
}

function InvoiceList({ invoices }: { invoices: readonly Invoice[] }) {
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<Invoice | null>(null);
  const close = useCallback(() => setOpen(null), []);
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? invoices.filter((i) => `${i.title} ${i.gigger}`.toLowerCase().includes(q)) : invoices;
  }, [invoices, search]);

  return (
    <>
      <div className="mb-1 flex items-center justify-between gap-3">
        <h1 className="flex items-center gap-2 text-xl font-bold text-foreground">
          <FileText aria-hidden="true" className="h-5 w-5 text-accent-ink" /> Invoices
        </h1>
        <Button variant="outline" size="sm" disabled={invoices.length === 0} onClick={() => downloadCsv(invoices)}>
          <Download aria-hidden="true" className="h-4 w-4" /> CSV
        </Button>
      </div>
      <p className="mb-4 text-sm text-fg-muted">
        One for each finished gig you paid for. {invoices.length} total.
      </p>

      <div className="relative mb-4">
        <Search aria-hidden="true" className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-subtle" />
        <input
          type="search"
          aria-label="Search invoices"
          placeholder="Search by gig or gigger"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full rounded-control border border-line bg-card py-2 pl-9 pr-4 text-sm text-foreground placeholder:text-fg-subtle"
        />
      </div>

      {shown.length === 0 ? (
        <p className="py-12 text-center text-sm text-fg-muted">
          {search ? "No invoices match your search." : "No invoices yet. One appears here when a gig you paid for is finished."}
        </p>
      ) : (
        <ul className="space-y-2">
          {shown.map((invoice) => (
            <li key={invoice.id}>
              <button
                type="button"
                onClick={() => setOpen(invoice)}
                className="flex w-full items-center justify-between gap-4 rounded-card border border-line bg-card p-4 text-left transition-colors hover:border-line-strong"
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold text-foreground">{invoice.title}</span>
                  <span className="mt-0.5 block text-xs text-fg-muted">
                    {[invoice.gigger, invoice.category].filter(Boolean).join(" · ")}
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="block text-sm font-semibold tabular-nums text-foreground">{formatCents(invoice.totalCents)}</span>
                  <span className="block text-xs text-fg-muted">{formatInvoiceDate(invoice.completedAt)}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {open && <InvoiceDialog invoice={open} onClose={close} />}
    </>
  );
}
