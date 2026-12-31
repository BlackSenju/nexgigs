"use client";

import { useCallback, useEffect, useState } from "react";
import { Download, ExternalLink, Loader2, Printer } from "lucide-react";
import { PrintedSummary } from "@/components/earnings/printed-summary";
import { TaxTips } from "@/components/earnings/tax-tips";
import { YearlySummary } from "@/components/earnings/yearly-summary";
import { BackButton } from "@/components/ui/back-button";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { getFinishedGigs } from "@/lib/actions/earnings";
import { earningsCsv, earningsYears, yearlyEarnings, type YearlyEarnings } from "@/lib/earnings";

const LOAD_FAILED = "We couldn't load your earnings. Check your connection and try again.";

function downloadCsv(summary: YearlyEarnings) {
  const url = URL.createObjectURL(new Blob([earningsCsv(summary)], { type: "text/csv;charset=utf-8;" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `nexgigs-earnings-${summary.year}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

type Loaded = { summary: YearlyEarnings; name: string };

/** One year of the member's earnings. A slower answer for a year they've left is ignored. */
function useYear(year: number | null) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (year === null) return;
    let current = true;
    setLoaded(null);
    setError(null);
    getFinishedGigs(year).then((result) => {
      if (!current) return;
      if (!result.ok) { setError(result.error); return; }
      setLoaded({ summary: yearlyEarnings(result.gigs, year), name: result.name });
    }).catch((loadError) => {
      console.error("[earnings] load failed:", loadError);
      if (current) setError(LOAD_FAILED);
    });
    return () => { current = false; };
  }, [year, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { loaded, error, retry };
}

function StripeButton() {
  const [problem, setProblem] = useState<string | null>(null);

  async function openDashboard() {
    setProblem(null);
    try {
      const data = await (await fetch("/api/stripe/dashboard")).json();
      if (data.url) window.open(data.url, "_blank");
      else setProblem("Set up payouts in Settings first, then your Stripe dashboard opens from here.");
    } catch (error) {
      console.error("[earnings] stripe dashboard failed:", error);
      setProblem("We couldn't open your Stripe dashboard. Check your connection and try again.");
    }
  }

  return (
    <>
      <Button type="button" variant="ghost" className="w-full" onClick={openDashboard}>
        <ExternalLink aria-hidden="true" className="h-4 w-4" /> Open Stripe dashboard
      </Button>
      {problem && <Notice tone="danger">{problem}</Notice>}
    </>
  );
}

export default function EarningsPage() {
  // Set in the browser: the page may have been built last year, or on a server
  // where it is already next year.
  const [years, setYears] = useState<number[]>([]);
  const [year, setYear] = useState<number | null>(null);
  useEffect(() => {
    const options = earningsYears(new Date());
    setYears(options);
    setYear(options[0]);
  }, []);
  const { loaded, error, retry } = useYear(year);

  return (
    <div className="mx-auto max-w-2xl space-y-6 px-4 py-4">
      <BackButton fallbackHref="/dashboard" />

      <header className="flex items-start justify-between gap-4">
        <div>
          <h1 className="page-title">Earnings</h1>
          <p className="mt-1 text-sm text-fg-muted">What you were paid for gigs, year by year.</p>
        </div>
        <select
          aria-label="Year"
          value={year ?? ""}
          disabled={year === null}
          onChange={(e) => setYear(Number(e.target.value))}
          className="min-h-11 rounded-control border border-line-strong bg-card px-3 text-sm text-foreground"
        >
          {years.map((y) => <option key={y} value={y}>{y}</option>)}
        </select>
      </header>

      {error && (
        <Notice tone="danger" action={<Button type="button" size="sm" variant="outline" onClick={retry}>Try again</Button>}>
          {error}
        </Notice>
      )}

      {!loaded && !error && (
        <div role="status" className="flex justify-center py-16">
          <Loader2 aria-hidden="true" className="h-6 w-6 animate-spin text-fg-subtle" />
          <span className="sr-only">Loading your earnings</span>
        </div>
      )}

      {loaded && (
        <>
          <div className="rounded-card border border-line bg-card p-4 shadow-card sm:p-6">
            <YearlySummary {...loaded} />
          </div>
          <PrintedSummary {...loaded} />
          <div className="grid gap-2 sm:grid-cols-2">
            <Button type="button" onClick={() => window.print()}>
              <Printer aria-hidden="true" className="h-4 w-4" /> Print or save as PDF
            </Button>
            <Button type="button" variant="outline" onClick={() => downloadCsv(loaded.summary)}>
              <Download aria-hidden="true" className="h-4 w-4" /> Spreadsheet (CSV)
            </Button>
          </div>
        </>
      )}

      <StripeButton />
      <TaxTips />
    </div>
  );
}
