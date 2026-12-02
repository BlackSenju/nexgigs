"use client";

import { useState, useEffect } from "react";
import { Smartphone, Download, CheckCircle, Share, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import Link from "next/link";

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
    <section id="install" className="py-20 px-4 border-t border-zinc-800 scroll-mt-20">
      <div className="mx-auto max-w-5xl">
        {/* Phase Notice */}
        <div className="text-center mb-12">
          <span className="inline-block text-xs font-medium text-brand-orange bg-brand-orange/10 px-3 py-1 rounded-full">
            🚀 Beta Phase — Milwaukee Launch
          </span>
          <h2 className="mt-4 text-3xl sm:text-4xl font-black text-white">
            Get NexGigs on Your Phone
          </h2>
          <p className="mt-3 text-zinc-400 max-w-2xl mx-auto">
            Our native app is in testing on the Google Play Store. In the meantime,
            install NexGigs as a web app for the full experience.
          </p>
        </div>

        <div className="grid md:grid-cols-2 gap-6">
          {/* Install PWA Card */}
          <div className="p-6 rounded-2xl bg-card border border-zinc-800">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-12 h-12 rounded-xl bg-brand-orange/10 flex items-center justify-center">
                <Download className="w-6 h-6 text-brand-orange" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-white">Install Now</h3>
                <p className="text-xs text-zinc-500">Available for everyone</p>
              </div>
            </div>
            <p className="text-sm text-zinc-400 mb-4 leading-relaxed">
              Install NexGigs as a standalone app on any device. Works just like
              a native app — fast, offline-ready, home screen icon.
            </p>
            <ul className="space-y-2 mb-5 text-xs text-zinc-400">
              <li className="flex items-center gap-2">
                <CheckCircle className="w-3.5 h-3.5 text-green-400 flex-shrink-0" />
                Works on iPhone, Android, and desktop
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle className="w-3.5 h-3.5 text-green-400 flex-shrink-0" />
                No app store download required
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle className="w-3.5 h-3.5 text-green-400 flex-shrink-0" />
                Push notifications supported
              </li>
            </ul>
            <Button
              onClick={handleInstall}
              className="w-full"
              disabled={!installPrompt && !isIOS && !isAndroid}
            >
              <Smartphone className="w-4 h-4 mr-2" />
              {isIOS ? "How to Install on iOS" : "Install NexGigs"}
            </Button>
            {!installPrompt && !isIOS && !isAndroid && (
              <p className="text-[10px] text-zinc-600 text-center mt-2">
                Open this page on your phone to install
              </p>
            )}
          </div>

          {/* Beta Tester Card */}
          <div className="p-6 rounded-2xl bg-gradient-to-br from-brand-orange/5 to-orange-600/5 border border-brand-orange/20">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-12 h-12 rounded-xl bg-brand-orange/10 flex items-center justify-center">
                <Smartphone className="w-6 h-6 text-brand-orange" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-white">Founding 100</h3>
                <p className="text-xs text-brand-orange">Early access, Android first</p>
              </div>
            </div>
            <p className="text-sm text-zinc-400 mb-4 leading-relaxed">
              Be one of the first 100 in Milwaukee: a founding badge, 6 months of a
              paid plan free, and the Android app before anyone else.
            </p>

            <Link
              href="/founders"
              className="flex w-full items-center justify-center rounded-lg bg-brand-orange px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-orange/90 transition-colors"
            >
              Join the Founding 100
            </Link>
            <p className="mt-2 text-[10px] text-zinc-500 text-center">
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
            className="max-w-sm w-full bg-card border border-zinc-800 rounded-2xl p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg font-bold text-white mb-4">Install on iPhone</h3>
            <div className="space-y-4">
              <div className="flex items-start gap-3">
                <div className="flex-shrink-0 w-8 h-8 rounded-full bg-brand-orange/10 flex items-center justify-center text-brand-orange text-sm font-bold">
                  1
                </div>
                <div className="flex-1">
                  <p className="text-sm text-white font-medium">Tap the Share button</p>
                  <div className="flex items-center gap-1.5 mt-1">
                    <Share className="w-4 h-4 text-zinc-500" />
                    <span className="text-xs text-zinc-500">at the bottom of Safari</span>
                  </div>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <div className="flex-shrink-0 w-8 h-8 rounded-full bg-brand-orange/10 flex items-center justify-center text-brand-orange text-sm font-bold">
                  2
                </div>
                <div className="flex-1">
                  <p className="text-sm text-white font-medium">Scroll down and tap</p>
                  <div className="flex items-center gap-1.5 mt-1">
                    <Plus className="w-4 h-4 text-zinc-500" />
                    <span className="text-xs text-zinc-500">&quot;Add to Home Screen&quot;</span>
                  </div>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <div className="flex-shrink-0 w-8 h-8 rounded-full bg-brand-orange/10 flex items-center justify-center text-brand-orange text-sm font-bold">
                  3
                </div>
                <div className="flex-1">
                  <p className="text-sm text-white font-medium">Tap &quot;Add&quot;</p>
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
