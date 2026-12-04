"use client";

import { useState, useEffect } from "react";
import { usePathname } from "next/navigation";
import { X, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";
import { installPromptCoversPage } from "@/lib/install-prompt";

export function PWAInstallPrompt() {
  const pathname = usePathname();
  const [show, setShow] = useState(false);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    // Don't show if already installed as TWA/PWA
    if (window.matchMedia("(display-mode: standalone)").matches) return;

    // Check if dismissed recently
    const dismissed = localStorage.getItem("nexgigs_pwa_dismissed");
    if (dismissed && Date.now() - Number(dismissed) < 7 * 24 * 60 * 60 * 1000) return;

    // Only offer the app to members; visitors haven't signed up yet.
    let signedIn = false;
    let cancelled = false;
    let deferred: Event | null = null;
    const isApple = /iPad|iPhone|iPod/.test(navigator.userAgent);
    createClient().auth.getUser().then(({ data: { user } }) => {
      if (cancelled || !user) return;
      signedIn = true;
      if (isApple) {
        setIsIOS(true);
        setShow(true);
      } else if (deferred) {
        setShow(true);
      }
    });

    // Android/desktop — listen for beforeinstallprompt
    const handler = (e: Event) => {
      e.preventDefault();
      deferred = e;
      setDeferredPrompt(e);
      if (signedIn) setShow(true);
    };

    window.addEventListener("beforeinstallprompt", handler);
    return () => {
      cancelled = true;
      window.removeEventListener("beforeinstallprompt", handler);
    };
  }, []);

  async function handleInstall() {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      setShow(false);
    }
  }

  function handleDismiss() {
    setShow(false);
    localStorage.setItem("nexgigs_pwa_dismissed", String(Date.now()));
  }

  // Kept for later pages rather than dismissed, since the member never saw it here.
  if (!show || installPromptCoversPage(pathname)) return null;

  return (
    <div className="fixed bottom-20 sm:bottom-4 left-4 right-4 z-50 max-w-md mx-auto">
      <div className="bg-card border border-line-strong rounded-card p-4 shadow-xl">
        <div className="flex items-start gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/icons/connected-n-192.png"
            alt="NexGigs"
            className="w-12 h-12 rounded-xl flex-shrink-0"
          />
          <div className="flex-1">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-sm font-bold text-foreground">Get the NexGigs App</h3>
                <p className="text-xs text-zinc-400 mt-0.5">
                  {isIOS
                    ? "Tap the share button, then \"Add to Home Screen\""
                    : "Install NexGigs for a faster, app-like experience"}
                </p>
              </div>
              <button onClick={handleDismiss} className="text-zinc-500 hover:text-foreground p-1">
                <X className="w-4 h-4" />
              </button>
            </div>
            {!isIOS && (
              <Button size="sm" className="mt-2 w-full" onClick={handleInstall}>
                <Download className="w-3.5 h-3.5 mr-1" /> Install App
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
