import { type YearlyEarnings } from "@/lib/earnings";
import { formatCents } from "@/lib/gig-payments";
import { cn } from "@/lib/utils";

// Shown on the page and, on its own, on paper: the print: colors are for white paper.
const MUTED = "text-fg-muted print:text-gray-600";
const STRONG = "text-foreground print:text-black";
const RULE = "border-line print:border-gray-300";

const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

function Total({ label, value, big }: { label: string; value: string; big?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2">
      <dt className={cn("text-sm", big ? cn("font-semibold", STRONG) : MUTED)}>{label}</dt>
      <dd className={cn("tabular-nums", STRONG, big ? "text-2xl font-bold" : "text-sm font-medium")}>{value}</dd>
    </div>
  );
}

function MonthTable({ summary }: { summary: YearlyEarnings }) {
  return (
    <table className="w-full text-sm">
      <caption className={cn("pb-2 text-left font-semibold", STRONG)}>By month</caption>
      <thead>
        <tr className={cn("border-b text-left text-xs", RULE, MUTED)}>
          <th scope="col" className="py-2 font-medium">Month</th>
          <th scope="col" className="py-2 text-right font-medium">Gigs</th>
          <th scope="col" className="py-2 text-right font-medium">Paid to you</th>
        </tr>
      </thead>
      <tbody>
        {summary.months.map((month) => (
          <tr key={month.name} className={cn("border-b", RULE, month.gigs > 0 ? STRONG : MUTED)}>
            <th scope="row" className="py-1.5 text-left font-normal">{month.name}</th>
            <td className="py-1.5 text-right tabular-nums">{month.gigs}</td>
            <td className="py-1.5 text-right tabular-nums">{formatCents(month.netCents)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function GigList({ summary }: { summary: YearlyEarnings }) {
  return (
    <section>
      <h3 className={cn("text-sm font-semibold", STRONG)}>Every gig</h3>
      <ul className={cn("mt-2 divide-y divide-line print:divide-gray-300")}>
        {summary.gigs.map((gig) => (
          <li key={gig.id} className="flex items-start justify-between gap-4 py-2.5 print:break-inside-avoid">
            <div className="min-w-0">
              <p className={cn("break-words text-sm font-medium", STRONG)}>{gig.title}</p>
              <p className={cn("text-xs", MUTED)}>{day(gig.completedAt)} · {gig.client}</p>
            </div>
            <div className="shrink-0 text-right">
              <p className={cn("text-sm font-semibold tabular-nums", STRONG)}>{formatCents(gig.netCents)}</p>
              {gig.feeCents > 0 && <p className={cn("text-xs", MUTED)}>after a {formatCents(gig.feeCents)} fee</p>}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** A year of gig earnings, in full: the totals, each month and every gig. */
export function YearlySummary({ summary, name }: { summary: YearlyEarnings; name: string }) {
  return (
    <section className="space-y-6">
      <div>
        <h2 className={cn("text-lg font-bold", STRONG)}>Your {summary.year} earnings</h2>
        <p className={cn("hidden text-sm print:block", MUTED)}>{name && `${name}, `}gigs on NexGigs</p>
      </div>
      <dl className={cn("divide-y divide-line print:divide-gray-300")}>
        <Total label="Paid to you" value={formatCents(summary.netCents)} big />
        <Total label="Gigs completed" value={String(summary.gigs.length)} />
        <Total label="Total gig price" value={formatCents(summary.grossCents)} />
        <Total label="NexGigs fees" value={formatCents(summary.feeCents)} />
      </dl>
      {summary.gigs.length === 0 ? (
        <p className={cn("text-sm leading-6", MUTED)}>
          No finished gigs in {summary.year}. Each gig shows up here once it&apos;s done and paid.
        </p>
      ) : (
        <>
          <MonthTable summary={summary} />
          <GigList summary={summary} />
        </>
      )}
    </section>
  );
}
