/**
 * Off-white or dark look. Off-white is the default; a person's pick is kept
 * in this browser (localStorage) and applied before first paint by
 * components/theme/theme-script.tsx, so pages never flash the wrong look.
 */
export type Theme = "light" | "dark";

export const DEFAULT_THEME: Theme = "light";
export const THEME_STORAGE_KEY = "nexgigs-theme";
/** Fired on window when the look changes, so maps and charts can follow. */
export const THEME_EVENT = "nexgigs:theme";
/** Browser chrome colour (address bar, Android status area) for each look. */
export const THEME_COLORS: Record<Theme, string> = { light: "#FAF8F5", dark: "#0A0A0A" };

export function isTheme(value: unknown): value is Theme {
  return value === "light" || value === "dark";
}

/** The look on the page right now. Off-white when called on the server. */
export function currentTheme(): Theme {
  if (typeof document === "undefined") return DEFAULT_THEME;
  const value = document.documentElement.dataset.theme;
  return isTheme(value) ? value : DEFAULT_THEME;
}

function setThemeColorMeta(theme: Theme) {
  document
    .querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')
    .forEach((meta) => meta.setAttribute("content", THEME_COLORS[theme]));
}

/** Switches the look and, unless told not to, remembers it in this browser. */
export function applyTheme(theme: Theme, { remember = true } = {}) {
  document.documentElement.dataset.theme = theme;
  setThemeColorMeta(theme);
  if (remember) {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Private mode or storage blocked: the look still changes for this visit.
    }
  }
  window.dispatchEvent(new CustomEvent<Theme>(THEME_EVENT, { detail: theme }));
}

/** Calls back whenever the look changes here or in another tab. */
export function subscribeToTheme(onChange: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key !== THEME_STORAGE_KEY) return;
    applyTheme(isTheme(event.newValue) ? event.newValue : DEFAULT_THEME, { remember: false });
  };
  window.addEventListener(THEME_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(THEME_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

/**
 * Runs inline in <head> before the page paints. Kept as plain ES5 in a
 * string because it runs before any bundle loads.
 */
export const THEME_BOOT_SCRIPT = `(function(){var k=${JSON.stringify(THEME_STORAGE_KEY)},c=${JSON.stringify(
  THEME_COLORS,
)},t=${JSON.stringify(DEFAULT_THEME)};try{var s=localStorage.getItem(k);if(s==="light"||s==="dark")t=s}catch(e){}document.documentElement.setAttribute("data-theme",t);function m(){var n=document.querySelectorAll('meta[name="theme-color"]');for(var i=0;i<n.length;i++)n[i].setAttribute("content",c[t])}m();document.addEventListener("DOMContentLoaded",m)})();`;
