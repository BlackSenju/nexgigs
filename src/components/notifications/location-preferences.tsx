"use client";

import { useEffect, useState } from "react";
import { MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";
import { reverseGeocode } from "@/lib/geocode";

type LocationState = "loading" | "guest" | "unsupported" | "off" | "on";

/**
 * Opt-in replacement for the old full-screen location prompt. Job-match alerts
 * and instant matching only reach members whose profile has coordinates, and
 * this is the only place in the app that records them.
 */
export function LocationPreferences() {
  const [state, setState] = useState<LocationState>("loading");
  const [city, setCity] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState("");

  useEffect(() => {
    let cancelled = false;
    async function load(): Promise<LocationState> {
      const supabase = createClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return "guest";
      // A saved location is a private column: a member reads their own
      // through nexgigs_my_profile().
      const { data: profile } = await supabase.rpc("nexgigs_my_profile").select("latitude, longitude, city").maybeSingle();
      if (!cancelled) setCity((profile?.city as string | null) ?? null);
      if (profile?.latitude != null && profile?.longitude != null) return "on";
      return "geolocation" in navigator ? "off" : "unsupported";
    }
    load().then((value) => {
      if (!cancelled) setState(value);
    }, () => {
      if (!cancelled) setState("unsupported");
    });
    return () => { cancelled = true; };
  }, []);

  function currentPosition(): Promise<GeolocationPosition> {
    return new Promise((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: false, timeout: 10000 });
    });
  }

  async function update() {
    setSaving(true);
    setFeedback("");
    try {
      const supabase = createClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        setState("guest");
        return;
      }

      if (state === "on") {
        const { error } = await supabase
          .from("nexgigs_profiles")
          .update({ latitude: null, longitude: null })
          .eq("id", user.id);
        if (error) throw error;
        setState("off");
        setFeedback("Nearby gig alerts are off. Your saved city stays on your profile.");
        return;
      }

      let position: GeolocationPosition;
      try {
        position = await currentPosition();
      } catch {
        setFeedback("We couldn't get your location. Allow location access in your browser and try again.");
        return;
      }
      const { latitude, longitude } = position.coords;
      const geo = await reverseGeocode(latitude, longitude).catch(() => null);
      const { error } = await supabase
        .from("nexgigs_profiles")
        .update({
          latitude,
          longitude,
          ...(geo?.city ? { city: geo.city } : {}),
          ...(geo?.state ? { state: geo.state } : {}),
          ...(geo?.neighborhood ? { neighborhood: geo.neighborhood } : {}),
        })
        .eq("id", user.id);
      if (error) throw error;
      if (geo?.city) setCity(geo.city);
      setState("on");
      setFeedback("Nearby gig alerts are on.");
    } catch {
      setFeedback("We couldn't update your location. Try again.");
    } finally {
      setSaving(false);
    }
  }

  if (state === "loading" || state === "guest") return null;

  return (
    <section aria-labelledby="nearby-alerts" className="relative py-5 pl-10">
      <h2 id="nearby-alerts" className="font-semibold">
        <MapPin aria-hidden="true" className="absolute left-0 top-5 h-6 w-6 text-accent-ink" /> Nearby gigs
      </h2>
      <p className="mt-1 text-sm leading-6 text-fg-muted">
        {state === "on"
          ? `We match you with gigs posted near${city ? ` ${city}` : " your saved location"}.`
          : "Save your location once to find gigs nearby."}
        {" "}Pro and Elite members also get alerts when several nearby gigs match their skills.
      </p>
      {(state === "on" || state === "off") && (
        <Button type="button" variant="outline" size="sm" className="mt-3 min-h-11" disabled={saving} onClick={update}>
          {saving ? "Updating…" : state === "on" ? "Remove saved location" : "Use my location"}
        </Button>
      )}
      {state === "unsupported" && <p className="mt-2 text-sm text-zinc-300">Location isn&apos;t available on this device.</p>}
      {feedback && <p role="status" className="mt-3 text-sm text-zinc-300">{feedback}</p>}
    </section>
  );
}
