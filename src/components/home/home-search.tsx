"use client";

import { useState } from "react";
import { MapPin, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ChipLink, ChipRow } from "@/components/ui/chip";
import { cn } from "@/lib/utils";

type Mode = "shop" | "gigs";

const MODES: { key: Mode; label: string; action: string; placeholder: string }[] = [
  { key: "shop", label: "Shop", action: "/shop", placeholder: "Cookies, candles, lessons…" },
  { key: "gigs", label: "Gigs", action: "/jobs", placeholder: "Lawn care, moving help, photography…" },
];

const SHOP_SHORTCUTS = [
  { href: "/shop", label: "Everything" },
  { href: "/shop?type=product", label: "Products" },
  { href: "/shop?type=service", label: "Services" },
  { href: "/shop?type=experience", label: "Experiences" },
  { href: "/shop?type=digital", label: "Digital" },
  { href: "/shop?get=local", label: "Pickup & in person" },
  { href: "/shop?get=ships", label: "Ships to you" },
];

interface HomeSearchProps {
  /** Gig categories to offer as shortcuts, in the words the post form uses. */
  gigCategories: readonly string[];
}

/**
 * The search box at the top of the home page. A plain GET form, so it works
 * before JavaScript loads; the Shop/Gigs switch only changes where it goes.
 */
export function HomeSearch({ gigCategories }: HomeSearchProps) {
  const [mode, setMode] = useState<Mode>("shop");
  const active = MODES.find((m) => m.key === mode) ?? MODES[0];

  return (
    <div>
      <div role="group" aria-label="What to search" className="inline-flex rounded-full border border-line bg-card p-1">
        {MODES.map((m) => (
          <button
            key={m.key}
            type="button"
            aria-pressed={mode === m.key}
            onClick={() => setMode(m.key)}
            className={cn(
              "min-h-9 rounded-full px-5 text-sm font-semibold transition-colors focus-visible:outline-offset-0",
              mode === m.key ? "bg-foreground text-background" : "text-fg-muted hover:text-foreground",
            )}
          >
            {m.label}
          </button>
        ))}
      </div>

      <form
        role="search"
        action={active.action}
        method="get"
        className="mt-3 flex flex-col gap-2 rounded-card border border-line bg-card p-2 shadow-card sm:flex-row sm:items-center"
      >
        <label className="relative flex-1">
          <span className="sr-only">{mode === "shop" ? "What are you looking for?" : "What kind of work?"}</span>
          <Search aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-fg-subtle" />
          <input
            type="search"
            name="q"
            maxLength={100}
            placeholder={active.placeholder}
            className="min-h-12 w-full rounded-control bg-transparent pl-11 pr-3 text-base text-foreground placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-hover"
          />
        </label>
        {mode === "shop" && (
          <label className="relative border-t border-line sm:w-56 sm:border-l sm:border-t-0">
            <span className="sr-only">Near city or ZIP code</span>
            <MapPin aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-fg-subtle" />
            <input
              type="text"
              name="near"
              maxLength={80}
              placeholder="City or ZIP"
              className="min-h-12 w-full rounded-control bg-transparent pl-11 pr-3 text-base text-foreground placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-hover"
            />
          </label>
        )}
        <Button type="submit" size="lg" className="sm:px-7">Search</Button>
      </form>

      <ChipRow aria-label={mode === "shop" ? "Shop shortcuts" : "Gig categories"} role="group" className="mt-4">
        {mode === "shop"
          ? SHOP_SHORTCUTS.map(({ href, label }) => <ChipLink key={href} href={href}>{label}</ChipLink>)
          : [
              <ChipLink key="all" href="/jobs">All gigs</ChipLink>,
              ...gigCategories.map((name) => (
                <ChipLink key={name} href={`/jobs?category=${encodeURIComponent(name)}`}>{name}</ChipLink>
              )),
            ]}
      </ChipRow>
    </div>
  );
}
