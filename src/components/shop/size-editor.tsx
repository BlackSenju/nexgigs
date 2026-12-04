"use client";

import { useId, useState } from "react";
import { Plus, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { MAX_SIZE_LABEL, MAX_SIZES, SIZE_PRESETS, type SizeRow } from "@/lib/shop-sizes";

const PRESET_ORDER = new Map<string, number>(SIZE_PRESETS.map((label, index) => [label.toLowerCase(), index]));

/** Adds a preset where it belongs among the other presets; anything else goes last. */
function withSize(rows: readonly SizeRow[], label: string): SizeRow[] {
  const rank = PRESET_ORDER.get(label.toLowerCase());
  const next = { label, stock: "" };
  if (rank === undefined) return [...rows, next];
  const at = rows.findIndex((row) => (PRESET_ORDER.get(row.label.toLowerCase()) ?? Infinity) > rank);
  return at === -1 ? [...rows, next] : [...rows.slice(0, at), next, ...rows.slice(at)];
}

/**
 * Picks a listing's sizes and, when stock is tracked, how many of each.
 * Shared by the sell form and the listing's stock settings.
 */
export function SizeEditor({ rows, onChange, tracksStock }: {
  rows: readonly SizeRow[];
  onChange: (rows: SizeRow[]) => void;
  /** Show a stock box per size; off for made-to-order work. */
  tracksStock: boolean;
}) {
  const [custom, setCustom] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const customId = useId();
  const has = (label: string) => rows.some((row) => row.label.toLowerCase() === label.toLowerCase());
  const full = rows.length >= MAX_SIZES;

  function togglePreset(label: string) {
    setNote(null);
    if (has(label)) {
      onChange(rows.filter((row) => row.label.toLowerCase() !== label.toLowerCase()));
    } else if (!full) {
      onChange(withSize(rows, label));
    }
  }

  function addCustom() {
    const label = custom.trim();
    if (!label) return;
    if (has(label)) {
      setNote(`${label} is already listed.`);
      return;
    }
    onChange(withSize(rows, label));
    setCustom("");
    setNote(null);
  }

  const setStock = (index: number, stock: string) =>
    onChange(rows.map((row, i) => (i === index ? { ...row, stock } : row)));

  return (
    <div className="space-y-4">
      <fieldset>
        <legend className="field-label mb-2">Sizes</legend>
        <div className="flex flex-wrap gap-2">
          {SIZE_PRESETS.map((label) => {
            const selected = has(label);
            return (
              <button
                key={label}
                type="button"
                aria-pressed={selected}
                disabled={!selected && full}
                onClick={() => togglePreset(label)}
                className={cn(
                  "min-h-11 min-w-12 rounded-control border px-3 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50",
                  selected
                    ? "border-foreground bg-surface-raised text-foreground"
                    : "border-line-strong text-fg-muted hover:border-fg-subtle hover:text-foreground",
                )}
              >
                {label}
              </button>
            );
          })}
        </div>
      </fieldset>

      <div className="space-y-1.5">
        <label htmlFor={customId} className="field-label">Another size</label>
        <div className="flex gap-2">
          <input
            id={customId}
            value={custom}
            maxLength={MAX_SIZE_LABEL}
            disabled={full}
            placeholder='e.g. "One size" or "10.5"'
            onChange={(e) => setCustom(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addCustom(); } }}
            className="min-h-11 w-full rounded-control border border-line-strong bg-transparent px-3 text-sm text-foreground placeholder:text-fg-subtle focus:border-foreground focus:outline-none disabled:opacity-50"
          />
          <button
            type="button"
            onClick={addCustom}
            disabled={full || !custom.trim()}
            className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-control border border-line-strong px-3 text-sm font-medium text-foreground hover:border-fg-subtle disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Plus aria-hidden="true" className="h-4 w-4" /> Add
          </button>
        </div>
        {note && <p role="status" className="text-xs text-fg-muted">{note}</p>}
        {full && <p className="text-xs text-fg-subtle">That&apos;s the most a listing can have ({MAX_SIZES}).</p>}
      </div>

      {rows.length > 0 && (
        <ul className="divide-y divide-line rounded-control border border-line">
          {rows.map((row, index) => (
            <li key={row.label} className="flex items-center gap-3 px-3 py-2">
              <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">{row.label}</span>
              {tracksStock && (
                <label className="flex items-center gap-2 text-xs text-fg-muted">
                  In stock
                  <input
                    inputMode="numeric"
                    value={row.stock}
                    placeholder="0"
                    aria-label={`${row.label} in stock`}
                    onChange={(e) => setStock(index, e.target.value)}
                    className="min-h-9 w-20 rounded-control border border-line-strong bg-transparent px-2 text-right text-sm tabular-nums text-foreground focus:border-foreground focus:outline-none"
                  />
                </label>
              )}
              <button
                type="button"
                aria-label={`Remove ${row.label}`}
                onClick={() => onChange(rows.filter((_, i) => i !== index))}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-control text-fg-muted hover:bg-card hover:text-foreground"
              >
                <X aria-hidden="true" className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs leading-5 text-fg-subtle">
        Every size costs the listing&apos;s price. Buyers pick one, and a size shows sold out when its stock reaches zero.
      </p>
    </div>
  );
}
