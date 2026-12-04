"use client";

import { type FormEvent, useEffect, useId, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { cn } from "@/lib/utils";

// The range the bid field has always pointed out. It is a prompt, not a
// block: the form still submits, as it did before.
const MIN_BID = 10;
const MAX_BID = 10000;

interface BidFormProps {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  /** A plain sentence about what went wrong, if the last attempt failed. */
  error: string | null;
  submitting: boolean;
  onSubmit: () => void;
  onCancel: () => void;
}

/** The bid step of applying to a gig: one amount, then send or cancel. */
export function BidForm({ value, onChange, placeholder, error, submitting, onSubmit, onCancel }: BidFormProps) {
  const fieldId = useId();
  const noteId = `${fieldId}-note`;
  const inputRef = useRef<HTMLInputElement>(null);

  // Opened by a tap on "Bid now", so move straight to the field. Focusing
  // also scrolls it into view on phones, where the button sits in a fixed bar.
  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  function handleChange(raw: string) {
    // Digits and one decimal point, to at most two places.
    const cleaned = raw.replace(/[^0-9.]/g, "");
    const parts = cleaned.split(".");
    if (parts.length > 2) return;
    if (parts[1] && parts[1].length > 2) return;
    onChange(cleaned);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!submitting) onSubmit();
  }

  const amount = Number(value);
  const belowMin = Boolean(value) && amount > 0 && amount < MIN_BID;
  const aboveMax = Boolean(value) && amount > MAX_BID;
  const rangeNote = belowMin
    ? `Minimum bid is $${MIN_BID}`
    : aboveMax
      ? `Maximum bid is $${MAX_BID.toLocaleString("en-US")}`
      : null;

  return (
    <form
      onSubmit={handleSubmit}
      aria-labelledby={`${fieldId}-title`}
      className="space-y-4 rounded-card border border-line bg-card p-4 shadow-card"
    >
      <h2 id={`${fieldId}-title`} className="text-base font-semibold text-foreground">Place your bid</h2>
      {error && <Notice tone="danger">{error}</Notice>}
      <div className="space-y-1.5">
        <label htmlFor={fieldId} className="field-label">Your bid</label>
        <div className="relative">
          <span aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-base text-fg-subtle">$</span>
          <input
            ref={inputRef}
            id={fieldId}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={value}
            onChange={(event) => handleChange(event.target.value)}
            placeholder={placeholder}
            aria-invalid={rangeNote ? true : undefined}
            aria-describedby={rangeNote ? noteId : undefined}
            className={cn("field pl-8 tabular-nums", rangeNote && "border-danger")}
          />
        </div>
        {rangeNote && <p id={noteId} className="text-sm text-danger">{rangeNote}</p>}
      </div>
      <div className="flex gap-2">
        <Button type="button" variant="outline" className="flex-1" onClick={onCancel} disabled={submitting}>
          Cancel
        </Button>
        <Button type="submit" className="flex-1" loading={submitting}>
          {submitting ? "Sending" : "Submit bid"}
        </Button>
      </div>
    </form>
  );
}
