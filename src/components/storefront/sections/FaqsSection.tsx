"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import type { Faq } from "@/lib/actions/storefronts";
import { cn } from "@/lib/utils";

export interface FaqsSectionProps {
  faqs: Faq[] | null;
}

export function FaqsSection({ faqs }: FaqsSectionProps) {
  const [openIndex, setOpenIndex] = useState<number | null>(0);
  if (!faqs || faqs.length === 0) return null;

  return (
    <section aria-labelledby="store-faqs-heading" className="max-w-3xl">
      <h2 id="store-faqs-heading" className="section-title">Common questions</h2>

      <ul className="mt-4 divide-y divide-line rounded-card border border-line bg-card shadow-card">
        {faqs.map((faq, i) => {
          const isOpen = openIndex === i;
          const answerId = `store-faq-answer-${i}`;
          return (
            <li key={i}>
              <h3>
                <button
                  type="button"
                  onClick={() => setOpenIndex(isOpen ? null : i)}
                  className="flex min-h-12 w-full items-start justify-between gap-3 px-4 py-4 text-left transition-colors hover:bg-surface-raised focus-visible:outline-offset-[-2px] sm:px-6"
                  aria-expanded={isOpen}
                  aria-controls={answerId}
                >
                  <span className="text-base font-semibold text-foreground">{faq.q}</span>
                  <ChevronDown
                    aria-hidden="true"
                    className={cn("mt-0.5 h-5 w-5 shrink-0 text-fg-subtle transition-transform", isOpen && "rotate-180")}
                  />
                </button>
              </h3>
              {isOpen && (
                <div id={answerId} className="px-4 pb-4 text-sm leading-6 text-fg-muted sm:px-6">
                  {faq.a}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
