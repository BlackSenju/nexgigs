import type { HowItWorksStep } from "@/lib/actions/storefronts";

export interface HowItWorksSectionProps {
  steps: HowItWorksStep[] | null;
}

export function HowItWorksSection({ steps }: HowItWorksSectionProps) {
  if (!steps || steps.length === 0) return null;

  return (
    <section aria-labelledby="store-steps-heading">
      <h2 id="store-steps-heading" className="section-title">How it works</h2>
      <p className="mt-1 text-sm leading-6 text-fg-muted">What to expect, step by step.</p>

      <ol className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {steps.map((step) => (
          <li
            key={step.step}
            className="flex flex-col gap-2 rounded-card border border-line bg-card p-4 shadow-card sm:p-6"
          >
            {/* The number takes the seller's brand colour; the text stays on neutral tokens. */}
            <span
              aria-hidden="true"
              className="flex h-10 w-10 items-center justify-center rounded-full bg-[color:var(--sf-brand)] text-base font-bold text-[color:var(--sf-on-brand)]"
            >
              {step.step}
            </span>
            <h3 className="text-base font-semibold text-foreground">{step.title}</h3>
            <p className="text-sm leading-6 text-fg-muted">{step.body}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
