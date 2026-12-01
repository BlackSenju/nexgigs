"use client";

import { useState, useRef, useEffect, useId } from "react";
import { cn } from "@/lib/utils";
import { US_STATES } from "@/lib/us-states";
import { ChevronDown, Search } from "lucide-react";

interface StateSelectProps {
  value: string;
  onChange: (code: string) => void;
  label?: string;
  error?: string;
  id?: string;
}

export function StateSelect({ value, onChange, label, error, id: givenId }: StateSelectProps) {
  const generatedId = useId();
  const id = givenId ?? generatedId;
  const errorId = error ? `${id}-error` : undefined;
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const ref = useRef<HTMLDivElement>(null);

  const filtered = US_STATES.filter(
    (s) =>
      s.name.toLowerCase().includes(search.toLowerCase()) ||
      s.code.toLowerCase().includes(search.toLowerCase())
  );

  const selected = US_STATES.find((s) => s.code === value);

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
          <span className="min-w-0 truncate">
            {selected ? `${selected.code} — ${selected.name}` : "Select state"}
          </span>
          <ChevronDown
            aria-hidden="true"
            className={cn("h-4 w-4 shrink-0 text-fg-subtle transition-transform", open && "rotate-180")}
          />
        </button>

        {open && (
          <div className="absolute z-50 mt-1 max-h-60 w-full overflow-hidden rounded-control border border-line bg-surface-raised shadow-pop">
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
                  aria-label="Search states"
                  placeholder="Search states..."
                  autoFocus
                  className="min-h-9 w-full rounded-control border border-line-strong bg-card py-1.5 pl-8 pr-3 text-sm text-foreground placeholder:text-fg-subtle focus:border-accent-hover focus:outline-none focus:ring-1 focus:ring-accent-hover"
                />
              </div>
            </div>
            <div className="max-h-48 overflow-y-auto">
              {filtered.map((state) => (
                <button
                  key={state.code}
                  type="button"
                  onClick={() => {
                    onChange(state.code);
                    setOpen(false);
                    setSearch("");
                  }}
                  className={cn(
                    "w-full px-3 py-2 text-left text-sm transition-colors hover:bg-surface-hover hover:text-foreground focus-visible:outline-offset-[-2px]",
                    value === state.code
                      ? "bg-surface-hover text-foreground"
                      : "text-fg-muted"
                  )}
                >
                  <span className="font-medium">{state.code}</span>
                  <span className="ml-2 text-fg-subtle">{state.name}</span>
                </button>
              ))}
              {filtered.length === 0 && (
                <p className="px-3 py-4 text-center text-sm text-fg-subtle">No states found</p>
              )}
            </div>
          </div>
        )}
      </div>
      {error && <p id={errorId} className="text-sm text-danger">{error}</p>}
    </div>
  );
}
