import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { SiteAnalytics } from "@/components/site-analytics";
import "./globals.css";
import { ThemeScript } from "@/components/theme/theme-script";
import { pageMetadata } from "@/lib/seo";
import { siteUrl } from "@/lib/site-url";
import { DEFAULT_THEME, THEME_COLORS } from "@/lib/theme";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });

export const metadata: Metadata = {
  // Turns each page's own path into a full address (see lib/seo.ts).
  metadataBase: new URL(siteUrl()),
  // For pages that don't set their own.
  ...pageMetadata({
    title: "NexGigs — Your City. Your Skill. Your Money.",
    description:
      "Find local gigs, hire independent help, and discover products and services from Milwaukee sellers on NexGigs.",
  }),
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "NexGigs",
  },
};

export const viewport: Viewport = {
  // Swapped to the saved look by ThemeScript before first paint.
  themeColor: THEME_COLORS[DEFAULT_THEME],
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={inter.variable} data-theme={DEFAULT_THEME} suppressHydrationWarning>
      <head>
        <ThemeScript />
        <link rel="apple-touch-icon" href="/icons/connected-n-apple-180.png" />
      </head>
      <body className="bg-background text-foreground font-sans antialiased">
        {children}
        <SiteAnalytics />
        <script
          dangerouslySetInnerHTML={{
            __html: `if('serviceWorker' in navigator){window.addEventListener('load',function(){navigator.serviceWorker.register('/sw.js').catch(function(){})})}`
          }}
        />
      </body>
    </html>
  );
}
