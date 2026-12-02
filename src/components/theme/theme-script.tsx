import { THEME_BOOT_SCRIPT } from "@/lib/theme";

/** Sets the saved look on <html> before first paint. Render inside <head>. */
export function ThemeScript() {
  return <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />;
}
