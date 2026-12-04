import { Navbar } from "@/components/layout/navbar";
import { MobileNav } from "@/components/layout/mobile-nav";
import { DesktopSidebar } from "@/components/layout/desktop-sidebar";
import { PWAInstallPrompt } from "@/components/ui/pwa-install";
import { TourOverlay } from "@/components/onboarding/tour-overlay";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-background">
      <a href="#app-content" className="sr-only z-[60] rounded-lg bg-foreground px-4 py-2 text-brand-black focus:not-sr-only focus:fixed focus:left-4 focus:top-3">Skip to content</a>
      <Navbar />
      <DesktopSidebar />
      <main id="app-content" tabIndex={-1} className="pb-20 pt-16 focus:outline-none sm:pb-8 lg:pl-56">{children}</main>
      <MobileNav />
      <PWAInstallPrompt />
      <TourOverlay />
    </div>
  );
}
