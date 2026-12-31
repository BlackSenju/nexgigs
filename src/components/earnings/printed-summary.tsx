"use client";

import { createPortal } from "react-dom";
import { YearlySummary } from "@/components/earnings/yearly-summary";
import { type YearlyEarnings } from "@/lib/earnings";

/**
 * The copy of the summary that goes on paper or into a PDF. It sits directly
 * in <body>, so globals.css can leave the rest of the page out of the printout.
 */
export function PrintedSummary(props: { summary: YearlyEarnings; name: string }) {
  return createPortal(
    <div data-print-root className="hidden print:block">
      <YearlySummary {...props} />
    </div>,
    document.body,
  );
}
