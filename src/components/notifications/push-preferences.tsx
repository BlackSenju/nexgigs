"use client";

import { useEffect, useState } from "react";
import { BellRing } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { hasPushSubscription, removePushSubscription, savePushSubscription, testDeviceAlert } from "@/lib/actions/push-subscriptions";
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
  const [testing, setTesting] = useState(false);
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
      return Notification.permission === "granted" && subscription && await hasPushSubscription(subscription.endpoint) ? "on" : "off";
    }
    load().then((value) => {
      if (!cancelled) setState(value);
    }, () => {
      if (!cancelled) setState("unsupported");
    });
    return () => { cancelled = true; };
  }, []);

  async function testAlert() {
    setTesting(true);
    setFeedback("");
    try {
      const registration = await navigator.serviceWorker.getRegistration();
      const subscription = await registration?.pushManager.getSubscription();
      const result = subscription ? await testDeviceAlert(subscription.endpoint) : "missing";
      if (result === "expired" || result === "missing") {
        if (result === "expired") await subscription?.unsubscribe().catch(() => false);
        setState("off");
        setFeedback("Reconnect this device by turning alerts on again.");
      } else if (result === "guest") {
        setState("guest");
      } else if (result === "limited") {
        setFeedback("Wait a minute before sending another test.");
      } else if (result === "sent") {
        setFeedback("Test sent. If it doesn’t appear, check your device’s notification settings.");
      } else {
        setFeedback("We couldn’t send the test. Try again later.");
      }
    } catch {
      setFeedback("We couldn’t send the test. Try again later.");
    } finally {
      setTesting(false);
    }
  }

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
      }
    } catch {
      if (newSubscription) await newSubscription.unsubscribe().catch(() => false);
      setFeedback("We couldn't update alerts. Try again.");
    } finally {
      setSaving(false);
    }
  }

  if (state === "loading") return null;

  return (
    <section aria-labelledby="browser-alerts" className="relative py-5 pl-10">
      <h2 id="browser-alerts" className="flex items-center gap-2 font-semibold">
        <BellRing aria-hidden="true" className="absolute left-0 top-5 h-6 w-6 text-accent-ink" />
        Alerts on this device
        {(state === "on" || state === "off") && <span className="ml-auto text-sm font-medium text-fg-muted">{state === "on" ? "On" : "Off"}</span>}
      </h2>
      <p className="mt-1 text-sm leading-6 text-fg-muted">
        Get alerts for new messages, gig applications and support replies. We’ll also let you know when you’re hired or an order changes.
      </p>
      {(state === "on" || state === "off") && (
        <div className="mt-3 flex flex-wrap gap-2">
          {state === "on" && (
            <Button type="button" size="sm" className="min-h-11" disabled={saving} loading={testing} onClick={testAlert}>
              Send test alert
            </Button>
          )}
          <Button type="button" variant={state === "on" ? "ghost" : "primary"} size="sm" className="min-h-11" disabled={testing} loading={saving} onClick={update}>
            {state === "on" ? "Turn off" : "Turn on alerts"}
          </Button>
        </div>
      )}
      {state === "guest" && <Link href="/login" className="mt-2 inline-block text-sm font-semibold text-accent-ink hover:underline">Sign in to manage alerts</Link>}
      {state === "unsupported" && <p className="mt-2 text-sm text-fg-muted">Alerts aren’t available here. On iPhone or iPad, add NexGigs to your Home Screen from Safari, then open it there.</p>}
      {state === "blocked" && <p className="mt-2 text-sm text-zinc-300">Allow notifications in your browser settings, then reload this page.</p>}
      {feedback && <p role="status" className="mt-3 text-sm text-zinc-300">{feedback}</p>}
    </section>
  );
}
