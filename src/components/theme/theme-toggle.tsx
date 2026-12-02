"use client";

import { Moon, Sun } from "lucide-react";
import { cn } from "@/lib/utils";
import { useTheme } from "./use-theme";

/** Sun/moon button that flips between the off-white and dark looks. */
export function ThemeToggle({ className }: { className?: string }) {
  const [theme, setTheme] = useTheme();
  const isDark = theme === "dark";
  const label = isDark ? "Switch to light mode" : "Switch to dark mode";
  const Icon = isDark ? Sun : Moon;

  return (
    <button
      type="button"
      onClick={() => setTheme(isDark ? "light" : "dark")}
      aria-label={label}
      title={label}
      className={cn(
        "grid h-10 w-10 place-items-center rounded-control text-fg-muted transition-colors hover:bg-card hover:text-foreground",
        className,
      )}
    >
      <Icon aria-hidden="true" className="h-[18px] w-[18px]" />
    </button>
  );
}

/** Two-option picker for the settings screen. */
export function ThemePicker() {
  const [theme, setTheme] = useTheme();
  const options = [
    { value: "light", label: "Light", hint: "Off-white, the standard look", Icon: Sun },
    { value: "dark", label: "Dark", hint: "Easier on the eyes at night", Icon: Moon },
  ] as const;

  return (
    <div role="radiogroup" aria-label="Appearance" className="grid grid-cols-2 gap-2">
      {options.map(({ value, label, hint, Icon }) => {
        const selected = theme === value;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => setTheme(value)}
            className={cn(
              "flex min-h-11 items-start gap-3 rounded-control border p-3 text-left transition-colors",
              selected
                ? "border-accent bg-accent/10 text-foreground"
                : "border-line bg-card text-fg-muted hover:border-line-strong hover:text-foreground",
            )}
          >
            <Icon aria-hidden="true" className={cn("mt-0.5 h-4 w-4 shrink-0", selected && "text-accent-ink")} />
            <span>
              <span className="block text-sm font-semibold text-foreground">{label}</span>
              <span className="block text-xs text-fg-muted">{hint}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
