// General tax pointers for giggers. Figures that change are left out or dated:
// the 1099 line is for 2026 pay and goes up with inflation from 2027.

const TIPS: { title: string; body: string }[] = [
  {
    title: "You work for yourself.",
    body: "NexGigs doesn't take taxes out of your pay. You're responsible for self-employment tax (15.3%) plus income tax.",
  },
  { title: "Set some aside.", body: "Many people keep 25-30% of what they earn in a separate account for taxes." },
  {
    title: "Keep track of what you spend.",
    body: "Tools, supplies, mileage, phone, internet and NexGigs fees for your work can often be deducted.",
  },
  {
    title: "You may need to pay every quarter.",
    body: "If you expect to owe $1,000 or more, the IRS wants payments around April 15, June 15, September 15 and January 15.",
  },
  {
    title: "1099 forms.",
    body: "For 2026, the IRS line for reporting most contractor pay went up from $600 to $2,000. You owe tax on what you earn even if you don't get a form.",
  },
  { title: "Mileage.", body: "Driving to gigs can be deducted at a set rate per mile. The IRS changes the rate, sometimes mid-year, so look it up on irs.gov for the dates you drove." },
];

export function TaxTips() {
  return (
    <section aria-labelledby="tax-tips" className="rounded-card border border-line bg-card p-4 shadow-card">
      <h2 id="tax-tips" className="text-sm font-bold text-foreground">Tax tips for giggers</h2>
      <div className="mt-3 space-y-2 text-xs leading-relaxed text-fg-muted">
        {TIPS.map(({ title, body }) => (
          <p key={title}><strong className="text-foreground">{title}</strong> {body}</p>
        ))}
        <p className="italic">This is general information, not tax advice. A tax professional can help with your situation.</p>
      </div>
    </section>
  );
}
