"use client";

import { useEffect, useState } from "react";
import { Bell } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { hasPushSubscription, removePushSubscription, savePushSubscription } from "@/lib/actions/push-subscriptions";
import { createClient } from "@/lib/supabase/client";

const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
type PushState = "loading" | "guest" | "unsupported" | "blocked" | "off" | "on";

function applicationServerKey(key: string) {
  const normalized = key.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=")), (char) => char.charCodeAt(0));
}

export function PushPreferences() {
  const [state, setState] = useState<PushState>("loading");
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState("");

  useEffect(() => {
    let cancelled = false;
    async function load(): Promise<PushState> {
      const { data: { user } } = await createClient().auth.getUser();
      if (!user) return "guest";
      if (!publicKey || !("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "unsupported";
      if (Notification.permission === "denied") return "blocked";
      const registration = await navigator.serviceWorker.getRegistration();
      const subscription = await registration?.pushManager.getSubscription();
      return subscription && await hasPushSubscription(subscription.endpoint) ? "on" : "off";
    }
    load().then((value) => {
      if (!cancelled) setState(value);
    }, () => {
      if (!cancelled) setState("unsupported");
    });
    return () => { cancelled = true; };
  }, []);

  async function update() {
    if (!publicKey || (state !== "on" && state !== "off")) return;
    setSaving(true);
    setFeedback("");
    let newSubscription: PushSubscription | null = null;
    try {
      if (state === "off") {
        const permission = await Notification.requestPermission();
        if (permission !== "granted") {
          if (permission === "denied") setState("blocked");
          return;
        }
      }

      const registration = await navigator.serviceWorker.getRegistration();
      if (!registration?.active) {
        setFeedback("Reload the app and try again when it finishes loading.");
        return;
      }
      let subscription = await registration.pushManager.getSubscription();
      if (state === "on") {
        if (subscription) {
          const result = await removePushSubscription(subscription.endpoint);
          if (result.error) throw new Error(result.error);
        }
        setState("off");
        setFeedback("Browser alerts are off for your account on this device.");
      } else {
        if (!subscription) {
          subscription = await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: applicationServerKey(publicKey),
          });
          newSubscription = subscription;
        }
        const keys = subscription.toJSON().keys;
        const result = await savePushSubscription({
          endpoint: subscription.endpoint,
          p256dh: keys?.p256dh ?? "",
          auth: keys?.auth ?? "",
        });
        if (result.error) throw new Error(result.error);
        setState("on");
        setFeedback("Browser alerts are on for this device.");
      }
    } catch {
      if (newSubscription) await newSubscription.unsubscribe().catch(() => false);
      setFeedback("We couldn't update browser alerts. Try again.");
    } finally {
      setSaving(false);
    }
  }

  if (state === "loading") return null;

  return (
    <section aria-labelledby="browser-alerts" className="mb-6 rounded-xl border border-line bg-card p-4 sm:p-5">
      <h2 id="browser-alerts" className="flex items-center gap-2 text-sm font-semibold">
        <Bell aria-hidden="true" className="h-4 w-4 text-accent-ink" /> Browser alerts
      </h2>
      <p className="mt-2 text-sm leading-6 text-zinc-400">
        Get an alert on this device when someone applies to your gig, you&apos;re hired, or support replies.
        With Pro or Elite, also when gigs near you need people.
      </p>
      {(state === "on" || state === "off") && (
        <Button type="button" variant="outline" size="sm" className="mt-3" disabled={saving} onClick={update}>
          {saving ? "Updating…" : state === "on" ? "Turn off browser alerts" : "Turn on browser alerts"}
        </Button>
      )}
      {state === "guest" && <Link href="/login" className="mt-2 inline-block text-sm font-semibold text-accent-ink hover:underline">Sign in to manage alerts</Link>}
      {state === "unsupported" && <p className="mt-2 text-sm text-zinc-300">Browser alerts are unavailable on this device.</p>}
      {state === "blocked" && <p className="mt-2 text-sm text-zinc-300">Allow notifications in your browser settings, then reload this page.</p>}
      {feedback && <p role="status" className="mt-3 text-sm text-zinc-300">{feedback}</p>}
    </section>
  );
}
