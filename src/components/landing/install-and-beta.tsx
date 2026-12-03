"use client";

import { useState, useEffect } from "react";
import { Smartphone, Download, Share, Plus } from "lucide-react";
import { Button, ButtonLink } from "@/components/ui/button";
import { HOME_CITY } from "@/lib/constants";

export function InstallAndBeta() {
  const [isIOS, setIsIOS] = useState(false);
  const [isAndroid, setIsAndroid] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [installPrompt, setInstallPrompt] = useState<any>(null);
  const [showIOSInstructions, setShowIOSInstructions] = useState(false);

  useEffect(() => {
    const ua = typeof window !== "undefined" ? navigator.userAgent : "";
    setIsIOS(/iPad|iPhone|iPod/.test(ua));
    setIsAndroid(/Android/.test(ua));
    setIsStandalone(
      typeof window !== "undefined" &&
        window.matchMedia("(display-mode: standalone)").matches
    );

    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    window.addEventListener("beforeinstallprompt", handler);
    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  async function handleInstall() {
    if (installPrompt) {
      installPrompt.prompt();
      const { outcome } = await installPrompt.userChoice;
      if (outcome === "accepted") setInstallPrompt(null);
    } else if (isIOS) {
      setShowIOSInstructions(true);
    }
  }

  if (isStandalone) return null;

  return (
    <section id="install" className="border-t border-line px-4 py-12 sm:px-8 sm:py-14">
      <div className="mx-auto max-w-page">
        <div className="mb-5">
          <span className="mb-2 inline-block rounded-full bg-brand-orange/10 px-3 py-1 text-xs font-semibold text-accent-ink">
            Launching in {HOME_CITY}
          </span>
          <h2 className="section-title">NexGigs on your phone</h2>
        </div>

        <div className="grid md:grid-cols-2 gap-6">
          {/* Install PWA Card */}
          <div className="rounded-card border border-line bg-card p-5 shadow-card sm:p-6">
            <div className="flex items-center gap-3 mb-4">
              <div className="flex h-12 w-12 items-center justify-center rounded-control border border-line bg-surface-raised">
                <Download className="h-5 w-5 text-fg-muted" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-foreground">Install the web app</h3>
              </div>
            </div>
            <p className="text-sm text-zinc-400 mb-4 leading-relaxed">
              Add NexGigs to your home screen from a supported browser.
            </p>
            <Button
              onClick={handleInstall}
              variant="outline"
              className="w-full"
              disabled={!installPrompt && !isIOS && !isAndroid}
            >
              <Smartphone className="w-4 h-4 mr-2" />
              {isIOS ? "How to Install on iOS" : "Install NexGigs"}
            </Button>
            {!installPrompt && !isIOS && !isAndroid && (
              <p className="mt-2 text-center text-xs text-fg-subtle">
                Open this page on your phone to install
              </p>
            )}
          </div>

          {/* Founding 100: replaced the old Android beta list (main #29, #32) */}
          <div className="rounded-card border border-line bg-card p-5 shadow-card sm:p-6">
            <div className="flex items-center gap-3 mb-4">
              <div className="flex h-12 w-12 items-center justify-center rounded-control border border-line bg-surface-raised">
                <Smartphone className="h-5 w-5 text-fg-muted" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-foreground">Founding 100</h3>
                <p className="text-xs text-fg-subtle">Early access, Android first</p>
              </div>
            </div>
            <p className="text-sm text-zinc-400 mb-4 leading-relaxed">
              Be one of the first 100 in Milwaukee: a founding badge, 6 months of a
              paid plan free, and the Android app before anyone else.
            </p>
            <ButtonLink href="/founders" className="w-full">Join the Founding 100</ButtonLink>
            <p className="mt-2 text-center text-xs text-fg-subtle">
              Milwaukee sellers and gig workers. Android founders get the Google Play test first.
            </p>
          </div>
        </div>
      </div>

      {/* iOS Install Instructions Modal */}
      {showIOSInstructions && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onClick={() => setShowIOSInstructions(false)}
        >
          <div
            className="max-w-sm w-full bg-card border border-line rounded-card p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg font-bold text-foreground mb-4">Install on iPhone</h3>
            <div className="space-y-4">
              <div className="flex items-start gap-3">
                <div className="flex-shrink-0 w-8 h-8 rounded-full bg-brand-orange/10 flex items-center justify-center text-accent-ink text-sm font-bold">
                  1
                </div>
                <div className="flex-1">
                  <p className="text-sm text-foreground font-medium">Tap the Share button</p>
                  <div className="flex items-center gap-1.5 mt-1">
                    <Share className="w-4 h-4 text-zinc-500" />
                    <span className="text-xs text-zinc-500">at the bottom of Safari</span>
                  </div>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <div className="flex-shrink-0 w-8 h-8 rounded-full bg-brand-orange/10 flex items-center justify-center text-accent-ink text-sm font-bold">
                  2
                </div>
                <div className="flex-1">
                  <p className="text-sm text-foreground font-medium">Scroll down and tap</p>
                  <div className="flex items-center gap-1.5 mt-1">
                    <Plus className="w-4 h-4 text-zinc-500" />
                    <span className="text-xs text-zinc-500">&quot;Add to Home Screen&quot;</span>
                  </div>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <div className="flex-shrink-0 w-8 h-8 rounded-full bg-brand-orange/10 flex items-center justify-center text-accent-ink text-sm font-bold">
                  3
                </div>
                <div className="flex-1">
                  <p className="text-sm text-foreground font-medium">Tap &quot;Add&quot;</p>
                  <p className="text-xs text-zinc-500 mt-1">
                    NexGigs appears on your home screen
                  </p>
                </div>
              </div>
            </div>
            <Button onClick={() => setShowIOSInstructions(false)} className="w-full mt-6">
              Got it
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
