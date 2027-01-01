"use client";

import { useState, useRef, useEffect, useCallback, useId } from "react";
import { cn } from "@/lib/utils";
import { MapPin, Loader2 } from "lucide-react";

interface CityInputProps {
  value: string;
  onChange: (city: string) => void;
  onSelect?: (result: {
    city: string;
    state?: string;
    zipCode?: string;
    latitude?: number;
    longitude?: number;
  }) => void;
  state?: string;
  label?: string;
  error?: string;
  placeholder?: string;
  id?: string;
}

interface Suggestion {
  place_name: string;
  text: string;
  context: Array<{ id: string; text: string; short_code?: string }>;
  center: [number, number];
}

export function CityInput({
  value,
  onChange,
  onSelect,
  state,
  label,
  error,
  placeholder = "Start typing a city...",
  id: givenId,
}: CityInputProps) {
  const generatedId = useId();
  const id = givenId ?? generatedId;
  const errorId = error ? `${id}-error` : undefined;
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const debounceRef = useRef<NodeJS.Timeout>(undefined);

  const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN;

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const fetchSuggestions = useCallback(
    async (query: string) => {
      if (!token || query.length < 2) {
        setSuggestions([]);
        return;
      }

      setLoading(true);
      try {
        const stateFilter = state ? `,${state}` : "";
        const encoded = encodeURIComponent(`${query}${stateFilter}`);
        const res = await fetch(
          `https://api.mapbox.com/geocoding/v5/mapbox.places/${encoded}.json?access_token=${token}&country=US&types=place&limit=5`
        );
        const data = await res.json();
        setSuggestions(data.features ?? []);
        setOpen(true);
      } catch {
        setSuggestions([]);
      }
      setLoading(false);
    },
    [token, state]
  );

  function handleChange(val: string) {
    onChange(val);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => fetchSuggestions(val), 300);
  }

  function handleSelect(suggestion: Suggestion) {
    const cityName = suggestion.text;
    onChange(cityName);
    setOpen(false);
    setSuggestions([]);

    if (onSelect) {
      let stateCode: string | undefined;
      let zipCode: string | undefined;

      for (const ctx of suggestion.context ?? []) {
        if (ctx.id.startsWith("region.")) {
          stateCode = ctx.short_code?.replace("US-", "");
        }
        if (ctx.id.startsWith("postcode.")) {
          zipCode = ctx.text;
        }
      }

      onSelect({
        city: cityName,
        state: stateCode,
        zipCode,
        latitude: suggestion.center[1],
        longitude: suggestion.center[0],
      });
    }
  }

  return (
    <div className="space-y-1.5" ref={ref}>
      {label && (
        <label htmlFor={id} className="field-label">
          {label}
        </label>
      )}
      <div className="relative">
        <MapPin
          aria-hidden="true"
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-subtle"
        />
        <input
          id={id}
          type="text"
          value={value}
          onChange={(e) => handleChange(e.target.value)}
          onFocus={() => {
            if (suggestions.length > 0) setOpen(true);
          }}
          placeholder={placeholder}
          autoComplete="off"
          aria-invalid={error ? true : undefined}
          aria-describedby={errorId}
          className={cn("field pl-10 pr-9", error && "border-danger")}
        />
        {loading && (
          <Loader2
            aria-hidden="true"
            className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-fg-subtle"
          />
        )}

        {open && suggestions.length > 0 && (
          <div className="absolute z-50 mt-1 max-h-48 w-full overflow-y-auto rounded-control border border-line bg-surface-raised shadow-pop">
            {suggestions.map((s, i) => (
              <button
                key={i}
                type="button"
                onClick={() => handleSelect(s)}
                className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm text-fg-muted transition-colors hover:bg-surface-hover hover:text-foreground focus-visible:outline-offset-[-2px]"
              >
                <MapPin aria-hidden="true" className="h-4 w-4 shrink-0 text-fg-subtle" />
                <span>{s.place_name}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      {error && <p id={errorId} className="text-sm text-danger">{error}</p>}
    </div>
  );
}
