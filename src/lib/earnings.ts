// A gigger's year: what they were paid, by month and by gig. Pure, and worked
// out in the browser, so a gig counts on the day it was finished where the
// member is. (On the server, December 31 in Milwaukee is already January 1.)

import { csvCell, csvDay } from "@/lib/invoices";

/** One finished gig, as the server action sends it. */
export interface PaidGig {
  id: string;
  completedAt: string;
  title: string;
  category: string;
  city: string;
  client: string;
  grossCents: number;
  feeCents: number;
  netCents: number;
}

export interface MonthEarnings {
  name: string;
  netCents: number;
  gigs: number;
}

export interface YearlyEarnings {
  year: number;
  grossCents: number;
  feeCents: number;
  netCents: number;
  months: MonthEarnings[];
  /** Newest first. */
  gigs: PaidGig[];
}

export const FIRST_YEAR = 2024;

/** The years someone can pick, newest first. */
export function earningsYears(now: Date): number[] {
  const count = Math.max(1, now.getFullYear() - FIRST_YEAR + 1);
  return Array.from({ length: count }, (_, i) => now.getFullYear() - i);
}

const sum = (gigs: readonly PaidGig[], pick: (gig: PaidGig) => number) => gigs.reduce((total, gig) => total + pick(gig), 0);

export function yearlyEarnings(all: readonly PaidGig[], year: number): YearlyEarnings {
  const gigs = all
    .filter((gig) => new Date(gig.completedAt).getFullYear() === year)
    .sort((a, b) => new Date(b.completedAt).getTime() - new Date(a.completedAt).getTime());
  const months = Array.from({ length: 12 }, (_, month) => {
    const inMonth = gigs.filter((gig) => new Date(gig.completedAt).getMonth() === month);
    return {
      name: new Date(year, month, 1).toLocaleString("en-US", { month: "long" }),
      netCents: sum(inMonth, (gig) => gig.netCents),
      gigs: inMonth.length,
    };
  });
  return {
    year,
    grossCents: sum(gigs, (gig) => gig.grossCents),
    feeCents: sum(gigs, (gig) => gig.feeCents),
    netCents: sum(gigs, (gig) => gig.netCents),
    months,
    gigs,
  };
}

const dollars = (cents: number) => (cents / 100).toFixed(2);

/** The same gigs and totals as the page, for a spreadsheet. */
export function earningsCsv(summary: YearlyEarnings): string {
  const header = "Date,Gig,Category,City,Client,Gig price,NexGigs fee,Paid to you";
  const rows = summary.gigs.map((gig) => [
    csvDay(gig.completedAt), csvCell(gig.title), csvCell(gig.category), csvCell(gig.city), csvCell(gig.client),
    dollars(gig.grossCents), dollars(gig.feeCents), dollars(gig.netCents),
  ].join(","));
  return [
    header, ...rows, "",
    `Year,${summary.year}`,
    `Gigs completed,${summary.gigs.length}`,
    `Total gig price,${dollars(summary.grossCents)}`,
    `Total NexGigs fees,${dollars(summary.feeCents)}`,
    `Total paid to you,${dollars(summary.netCents)}`,
  ].join("\n");
}
