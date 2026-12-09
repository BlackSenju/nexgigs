"use client";

import { useEffect, useState } from "react";
import { CheckCircle, Copy, Loader2, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { joinFounders, type FounderJoined } from "@/lib/actions/founders";
import { DEVICES, LAUNCH_AREA_NAME, OFFERS, OFFER_LABELS, PLAY_TESTER_GROUP_URL, type FounderDevice, type FounderOffer } from "@/lib/founders";
import { FOUNDERS_PREFILL_KEY, parseFoundersPrefill } from "@/lib/feature-requests";

const DEVICE_LABELS: Record<FounderDevice, string> = { android: "Android", iphone: "iPhone", other: "Other" };
const SITE = "https://nexgigs.com";

function guessDevice(): FounderDevice | undefined {
  const ua = navigator.userAgent;
  if (/Android/i.test(ua)) return "android";
  if (/iPhone|iPad|iPod/i.test(ua)) return "iphone";
  return undefined;
}

function Choice<T extends string>({ name, options, labels, value, onChange }: {
  name: string; options: readonly T[]; labels: Record<T, string>; value: T | undefined; onChange: (v: T) => void;
}) {
  return (
    <div className="grid gap-2" role="radiogroup" aria-label={name}>
      {options.map((option) => (
        <label
          key={option}
          className={cn(
            "flex items-center gap-3 rounded-lg border px-3 py-2.5 text-sm cursor-pointer transition-colors",
            value === option ? "border-brand-orange bg-brand-orange/10 text-foreground" : "border-zinc-700 text-zinc-300 hover:border-zinc-500",
          )}
        >
          <input type="radio" name={name} value={option} checked={value === option} onChange={() => onChange(option)} className="accent-brand-orange" />
          {labels[option]}
        </label>
      ))}
    </div>
  );
}

export function FoundersForm({ referralCode, source }: { referralCode?: string; source?: string }) {
  const [firstName, setFirstName] = useState("");
  const [email, setEmail] = useState("");
  const [zipCode, setZipCode] = useState("");
  const [offers, setOffers] = useState<FounderOffer>();
  const [businessName, setBusinessName] = useState("");
  const [instagram, setInstagram] = useState("");
  const [device, setDevice] = useState<FounderDevice>();
  const [playEmail, setPlayEmail] = useState("");
  const [consent, setConsent] = useState(false);
  const [website, setWebsite] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [joined, setJoined] = useState<FounderJoined | null>(null);

  useEffect(() => { setDevice((d) => d ?? guessDevice()); }, []);
  // Someone who just asked to be featured on /feature: fill in what they typed there (same tab only).
  useEffect(() => {
    let stored: string | null = null;
    try {
      stored = sessionStorage.getItem(FOUNDERS_PREFILL_KEY);
      sessionStorage.removeItem(FOUNDERS_PREFILL_KEY);
    } catch {
      return;
    }
    const { firstName: first, email: mail, zipCode: zip, businessName: shop } = parseFoundersPrefill(stored);
    if (first) setFirstName((v) => v || first);
    if (mail) setEmail((v) => v || mail);
    if (zip) setZipCode((v) => v || zip);
    if (shop) setBusinessName((v) => v || shop);
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const result = await joinFounders({
        firstName, email, zipCode, offers: offers as FounderOffer, businessName, instagram,
        device: device as FounderDevice, playEmail: device === "android" ? playEmail : "",
        consent: consent as true, ref: referralCode, source, website,
      });
      if (result.ok) setJoined(result);
      else setError(result.error);
    } catch {
      setError("Couldn't reach NexGigs. Check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  }

  if (joined) return <ThankYou joined={joined} firstName={firstName} />;

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      <h2 className="text-lg font-bold text-foreground">Claim your spot</h2>
      <Input id="firstName" label="First name" autoComplete="given-name" value={firstName} onChange={(e) => setFirstName(e.target.value)} maxLength={50} required />
      <Input id="email" label="Email" type="email" autoComplete="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={320} required />
      <Input id="zipCode" label="Zip code" autoComplete="postal-code" inputMode="numeric" pattern="[0-9]{5}" value={zipCode} onChange={(e) => setZipCode(e.target.value.replace(/\D/g, "").slice(0, 5))} required />

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-zinc-300 mb-1">What would you do on NexGigs?</legend>
        <Choice name="offers" options={OFFERS} labels={OFFER_LABELS} value={offers} onChange={setOffers} />
      </fieldset>

      <Input id="businessName" label="Business or shop name (optional)" value={businessName} onChange={(e) => setBusinessName(e.target.value)} maxLength={80} />
      <Input id="instagram" label="Instagram (optional)" placeholder="@yourshop" value={instagram} onChange={(e) => setInstagram(e.target.value)} maxLength={60} />

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-zinc-300 mb-1">What phone do you use?</legend>
        <Choice name="device" options={DEVICES} labels={DEVICE_LABELS} value={device} onChange={setDevice} />
      </fieldset>

      {device === "android" && (
        <div className="rounded-lg border border-brand-orange/30 bg-brand-orange/5 p-3 space-y-2">
          <p className="text-xs text-zinc-300 leading-relaxed">
            Android founders get the app first through Google Play. Tell us the Google account you use on the Play Store so we can send you the install steps.
          </p>
          <Input id="playEmail" label="Google Play account (if different)" type="email" inputMode="email" placeholder="you@gmail.com" value={playEmail} onChange={(e) => setPlayEmail(e.target.value)} maxLength={320} />
          <p className="text-[11px] text-zinc-500">Leave blank if it&apos;s the email above.</p>
        </div>
      )}

      {/* People never see this; bots fill it in. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label htmlFor="website">Website</label>
        <input id="website" name="website" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
      </div>

      <label className="flex items-start gap-3 text-xs text-zinc-400 leading-relaxed cursor-pointer">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 accent-brand-orange" />
        <span>
          Email me about the NexGigs launch in {LAUNCH_AREA_NAME}. I can stop these emails any time with the link at the bottom of each one.
          See our <a href="/privacy" className="text-accent-ink underline">privacy policy</a>.
        </span>
      </label>

      {error && <p className="text-sm text-brand-red" role="alert">{error}</p>}

      <Button type="submit" className="w-full" disabled={submitting}>
        {submitting ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Saving your spot...</> : "Claim my spot"}
      </Button>
      {referralCode && <p className="text-[11px] text-zinc-500 text-center">Invited by a NexGigs founder</p>}
    </form>
  );
}

function ThankYou({ joined, firstName }: { joined: FounderJoined; firstName: string }) {
  const [copied, setCopied] = useState(false);
  const [canShare, setCanShare] = useState(false);
  const link = joined.referralCode ? `${SITE}/founders?ref=${joined.referralCode}` : `${SITE}/founders`;
  useEffect(() => { setCanShare(typeof navigator.share === "function"); }, []);

  const heading = joined.standing === "founder"
    ? `You're founder #${joined.position}${firstName ? `, ${firstName}` : ""}`
    : "You're on the list";
  const body = joined.standing === "founder"
    ? "Your spot and perks are saved. Check your email for the details."
    : joined.standing === "waitlist_full"
      ? `The founding spots in ${LAUNCH_AREA_NAME} are taken, so you're first in line after them.`
      : `We're starting in ${LAUNCH_AREA_NAME}. We'll email you when NexGigs opens near you.`;

  if (joined.alreadyJoined) {
    return (
      <div className="text-center space-y-4">
        <CheckCircle className="w-10 h-10 text-green-400 mx-auto" />
        <h2 className="text-xl font-black text-foreground">You&apos;re already on the list</h2>
        <p className="text-sm text-zinc-400">That email signed up before, so your spot is saved. Your welcome email has your place and your invite link.</p>
      </div>
    );
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  async function share() {
    try {
      await navigator.share({ title: "NexGigs Founding 100", text: `Join me as a NexGigs founder in ${LAUNCH_AREA_NAME}`, url: link });
    } catch {
      // They closed the share sheet; nothing to do.
    }
  }

  return (
    <div className="text-center space-y-4">
      <CheckCircle className="w-10 h-10 text-green-400 mx-auto" />
      <h2 className="text-xl font-black text-foreground">{heading}</h2>
      <p className="text-sm text-zinc-400">{body}</p>
      {joined.device === "android" && joined.standing !== "waitlist_area" && (
        <p className="text-sm text-zinc-300 rounded-lg border border-brand-orange/30 bg-brand-orange/5 p-3">
          You&apos;re on Android: <a href={PLAY_TESTER_GROUP_URL} target="_blank" rel="noopener noreferrer" className="text-accent-ink underline">join the NexGigs testers group</a> now
          with your Google Play account. When the test opens, we&apos;ll email you the link to install the app.
        </p>
      )}
      <div className="pt-2 space-y-2">
        <p className="text-sm text-foreground font-medium">Know a {LAUNCH_AREA_NAME} seller or gig worker? Send them your link:</p>
        <p className="text-xs text-zinc-400 break-all">{link}</p>
        <div className="flex gap-2">
          <Button type="button" variant="outline" className="flex-1" onClick={copy}>
            <Copy className="w-4 h-4 mr-2" />{copied ? "Copied" : "Copy link"}
          </Button>
          {canShare && (
            <Button type="button" className="flex-1" onClick={share}>
              <Share2 className="w-4 h-4 mr-2" />Share
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
