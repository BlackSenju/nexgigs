"use client";

import { useId, useState } from "react";
import { cn } from "@/lib/utils";
import { DollarSign } from "lucide-react";

interface CurrencyInputProps {
  value: string;
  onChange: (value: string) => void;
  label?: string;
  error?: string;
  placeholder?: string;
  min?: number;
  max?: number;
  id?: string;
}

export function CurrencyInput({
  value,
  onChange,
  label,
  error,
  placeholder = "0.00",
  min = 10,
  max = 10000,
  id: givenId,
}: CurrencyInputProps) {
  const generatedId = useId();
  const id = givenId ?? generatedId;
  const [focused, setFocused] = useState(false);

  function handleChange(raw: string) {
    // Only allow numbers and one decimal
    const cleaned = raw.replace(/[^0-9.]/g, "");
    const parts = cleaned.split(".");
    if (parts.length > 2) return;
    if (parts[1] && parts[1].length > 2) return;
    onChange(cleaned);
  }

  const numValue = Number(value);
  const belowMin = value && numValue < min && numValue > 0;
  const aboveMax = value && numValue > max;
  const invalid = Boolean(error || belowMin || aboveMax);
  const messageId = invalid ? `${id}-error` : undefined;

  return (
    <div className="space-y-1.5">
      {label && (
        <label htmlFor={id} className="field-label">
          {label}
        </label>
      )}
      <div className="relative">
        <div className="pointer-events-none absolute left-3 top-1/2 flex -translate-y-1/2 items-center">
          <DollarSign
            aria-hidden="true"
            className={cn("h-4 w-4", focused ? "text-foreground" : "text-fg-subtle")}
          />
        </div>
        <input
          id={id}
          type="text"
          inputMode="decimal"
          value={value}
          onChange={(e) => handleChange(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          placeholder={placeholder}
          aria-invalid={invalid || undefined}
          aria-describedby={messageId}
          className={cn("field pl-9 tabular-nums", invalid && "border-danger")}
        />
      </div>
      {invalid && (
        <div id={messageId} className="space-y-1 text-sm text-danger">
          {belowMin && <p>The minimum is ${min}</p>}
          {aboveMax && <p>The maximum is ${max.toLocaleString()}</p>}
          {error && <p>{error}</p>}
        </div>
      )}
    </div>
  );
}
