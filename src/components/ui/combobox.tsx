"use client";

import { useState, useRef, useEffect, useId } from "react";
import { cn } from "@/lib/utils";
import { ChevronDown, Search, Check } from "lucide-react";

interface ComboboxOption {
  value: string;
  label: string;
  description?: string;
}

interface ComboboxProps {
  options: ComboboxOption[];
  value: string;
  onChange: (value: string) => void;
  label?: string;
  placeholder?: string;
  searchPlaceholder?: string;
  error?: string;
  id?: string;
}

export function Combobox({
  options,
  value,
  onChange,
  label,
  placeholder = "Select...",
  searchPlaceholder = "Search...",
  error,
  id: givenId,
}: ComboboxProps) {
  const generatedId = useId();
  const id = givenId ?? generatedId;
  const errorId = error ? `${id}-error` : undefined;
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const ref = useRef<HTMLDivElement>(null);

  const filtered = options.filter(
    (o) =>
      o.label.toLowerCase().includes(search.toLowerCase()) ||
      o.value.toLowerCase().includes(search.toLowerCase()) ||
      (o.description?.toLowerCase().includes(search.toLowerCase()) ?? false)
  );

  const selected = options.find((o) => o.value === value);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
        setSearch("");
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  return (
    <div className="space-y-1.5" ref={ref}>
      {label && (
        <label htmlFor={id} className="field-label">
          {label}
        </label>
      )}
      <div className="relative">
        <button
          id={id}
          type="button"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-describedby={errorId}
          onClick={() => setOpen(!open)}
          className={cn(
            "field flex items-center justify-between gap-2 text-left",
            error && "border-danger",
            selected ? "text-foreground" : "text-fg-subtle"
          )}
        >
          <span className="min-w-0 truncate">{selected ? selected.label : placeholder}</span>
          <ChevronDown
            aria-hidden="true"
            className={cn("h-4 w-4 shrink-0 text-fg-subtle transition-transform", open && "rotate-180")}
          />
        </button>

        {open && (
          <div className="absolute z-50 mt-1 max-h-64 w-full overflow-hidden rounded-control border border-line bg-surface-raised shadow-pop">
            <div className="border-b border-line p-2">
              <div className="relative">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-subtle"
                />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={searchPlaceholder}
                  autoFocus
                  className="min-h-9 w-full rounded-control border border-line-strong bg-card py-1.5 pl-8 pr-3 text-sm text-foreground placeholder:text-fg-subtle focus:border-accent-hover focus:outline-none focus:ring-1 focus:ring-accent-hover"
                />
              </div>
            </div>
            <div className="max-h-52 overflow-y-auto">
              {filtered.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => {
                    onChange(option.value);
                    setOpen(false);
                    setSearch("");
                  }}
                  className={cn(
                    "flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm transition-colors hover:bg-surface-hover hover:text-foreground focus-visible:outline-offset-[-2px]",
                    value === option.value
                      ? "bg-surface-hover text-foreground"
                      : "text-fg-muted"
                  )}
                >
                  <div>
                    <div>{option.label}</div>
                    {option.description && (
                      <div className="text-xs text-fg-subtle">{option.description}</div>
                    )}
                  </div>
                  {value === option.value && <Check aria-hidden="true" className="h-4 w-4 shrink-0" />}
                </button>
              ))}
              {filtered.length === 0 && (
                <p className="px-3 py-4 text-center text-sm text-fg-subtle">No results found</p>
              )}
            </div>
          </div>
        )}
      </div>
      {error && <p id={errorId} className="text-sm text-danger">{error}</p>}
    </div>
  );
}
