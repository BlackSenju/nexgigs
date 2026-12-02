"use client";

import { useState, useEffect } from "react";
import { Smartphone, Download, CheckCircle, Loader2, Share, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { signupBetaTester } from "@/lib/actions/beta-tester";

export function InstallAndBeta() {
  const [isIOS, setIsIOS] = useState(false);
  const [isAndroid, setIsAndroid] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [installPrompt, setInstallPrompt] = useState<any>(null);
  const [showIOSInstructions, setShowIOSInstructions] = useState(false);

  // Beta tester form state
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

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

  async function handleBetaSignup(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim()) return;

    setSubmitting(true);
    setMessage(null);

    const result = await signupBetaTester({
      email: email.trim(),
      deviceType: "android",
    });

    if (result.error) {
      setMessage({ type: "error", text: result.error });
    } else {
      setMessage({
        type: "success",
        text: result.message ?? "You're on the list!",
      });
      setEmail("");
    }
    setSubmitting(false);
  }

  if (isStandalone) return null;

  return (
    <section id="install" className="border-t border-line px-4 py-12 sm:px-8 sm:py-14">
      <div className="mx-auto max-w-page">
        <div className="mb-5">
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

          {/* Beta Tester Card */}
          <div className="rounded-card border border-line bg-card p-5 shadow-card sm:p-6">
            <div className="flex items-center gap-3 mb-4">
              <div className="flex h-12 w-12 items-center justify-center rounded-control border border-line bg-surface-raised">
                <Smartphone className="h-5 w-5 text-fg-muted" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-foreground">Android beta</h3>
              </div>
            </div>
            <p className="text-sm text-zinc-400 mb-4 leading-relaxed">
              Leave your email for an invitation when Android testing is available.
            </p>

            {message?.type === "success" ? (
              <div className="p-4 rounded-xl bg-green-900/20 border border-green-700/30 text-center">
                <CheckCircle className="w-5 h-5 text-green-400 mx-auto" />
                <p className="mt-2 text-sm text-green-300">{message.text}</p>
              </div>
            ) : (
              <form onSubmit={handleBetaSignup} className="space-y-3">
                <Input
                  id="beta-email"
                  label="Email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  disabled={submitting}
                />
                {message?.type === "error" && (
                  <p className="text-xs text-brand-red">{message.text}</p>
                )}
                <Button type="submit" variant="outline" className="w-full" disabled={submitting}>
                  {submitting ? (
                    <>
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                      Signing up...
                    </>
                  ) : (
                    "Join Beta Testers"
                  )}
                </Button>
                <p className="text-center text-xs text-fg-subtle">
                  Android users only. We&apos;ll email you the Play Store link when testing opens.
                </p>
              </form>
            )}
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
