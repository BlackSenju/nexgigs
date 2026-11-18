import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { Analytics } from "@vercel/analytics/react";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });

export const metadata: Metadata = {
  title: "NexGigs — Your City. Your Skill. Your Money.",
  description:
    "Find local gigs, hire independent help, and discover products and services from Milwaukee sellers on NexGigs.",
  keywords: ["gig economy", "freelance", "local jobs", "side hustle", "Milwaukee"],
  manifest: "/manifest.json",
  openGraph: {
    title: "NexGigs — Your City. Your Skill. Your Money.",
    description:
      "Find local gigs, hire independent help, and discover products and services from Milwaukee sellers.",
    type: "website",
    url: "https://nexgigs.com",
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "NexGigs",
  },
};

export const viewport: Viewport = {
  themeColor: "#12110F",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={inter.variable}>
      <head>
        <link rel="apple-touch-icon" href="/icons/icon-192.png" />
      </head>
      <body className="bg-background text-foreground font-sans antialiased">
        {children}
        <Analytics />
        <script
          dangerouslySetInnerHTML={{
            __html: `if('serviceWorker' in navigator){window.addEventListener('load',function(){navigator.serviceWorker.register('/sw.js').catch(function(){})})}`
          }}
        />
      </body>
    </html>
  );
}
