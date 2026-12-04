"use client";

import { useCallback, useSyncExternalStore } from "react";
import { applyTheme, currentTheme, DEFAULT_THEME, subscribeToTheme, type Theme } from "@/lib/theme";

/** The current look and a setter that switches and remembers it. */
export function useTheme(): [Theme, (theme: Theme) => void] {
  const theme = useSyncExternalStore(subscribeToTheme, currentTheme, () => DEFAULT_THEME);
  const setTheme = useCallback((next: Theme) => applyTheme(next), []);
  return [theme, setTheme];
}
