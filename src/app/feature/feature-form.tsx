"use client";

import { useState } from "react";
import Link from "next/link";
import { CheckCircle, Loader2 } from "lucide-react";
import { Button, buttonClasses } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { requestFeature, type FeatureRequested } from "@/lib/actions/feature-requests";
import { LAUNCH_AREA_NAME } from "@/lib/founders";
import {
  CONTACT_PREFS, CONTACT_PREF_LABELS, FEATURE_LIMITS, FOUNDERS_PREFILL_KEY, foundersInviteHref, type ContactPref,
} from "@/lib/feature-requests";

/**
 * The "Get featured" form. Name, business, what it does, zip, and one way
 * to reach them. Never a street or home address.
 */
export function FeatureForm({ source }: { source?: string }) {
  const [name, setName] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [whatTheyDo, setWhatTheyDo] = useState("");
  const [zipCode, setZipCode] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [contactPref, setContactPref] = useState<ContactPref>();
  const [link, setLink] = useState("");
  const [note, setNote] = useState("");
  const [consent, setConsent] = useState(false);
  const [website, setWebsite] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<FeatureRequested | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const result = await requestFeature({
        name, businessName, whatTheyDo, zipCode, email, phone, contactPref, link, note,
        consent: consent as true, source, website,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      try {
        // This tab only, so the Founding 100 form can fill in what they just typed.
        sessionStorage.setItem(FOUNDERS_PREFILL_KEY, JSON.stringify(result.prefill));
      } catch {
        // Private browsing can refuse storage; the Founders form just starts empty.
      }
      setSent(result);
    } catch {
      setError("Couldn't reach NexGigs. Check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  }

  if (sent) return <ThankYou sent={sent} source={source} />;

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      <h2 className="text-lg font-bold text-foreground">Tell us about your business</h2>
      <Input id="name" label="Your name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={FEATURE_LIMITS.name} required />
      <Input id="businessName" label="Business name" autoComplete="organization" value={businessName} onChange={(e) => setBusinessName(e.target.value)} maxLength={FEATURE_LIMITS.businessName} required />
      <Input id="whatTheyDo" label="What your business does" placeholder="One line is plenty" value={whatTheyDo} onChange={(e) => setWhatTheyDo(e.target.value)} maxLength={FEATURE_LIMITS.whatTheyDo} required />
      <Input id="zipCode" label="Zip code" autoComplete="postal-code" inputMode="numeric" pattern="[0-9]{5}" value={zipCode} onChange={(e) => setZipCode(e.target.value.replace(/\D/g, "").slice(0, 5))} required />

      <fieldset className="space-y-3">
        <legend className="text-sm font-medium text-foreground mb-1">How can we reach you? Email, phone, or both.</legend>
        <Input id="email" label="Email" type="email" autoComplete="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={320} />
        <Input id="phone" label="Phone" type="tel" autoComplete="tel-national" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={20} />
      </fieldset>

      <fieldset>
        <legend className="text-sm font-medium text-foreground mb-2">Best way to reach you (optional)</legend>
        <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Best way to reach you">
          {CONTACT_PREFS.map((pref) => (
            <label
              key={pref}
              className={cn(
                "flex items-center justify-center gap-2 rounded-control border px-3 py-2.5 text-sm cursor-pointer transition-colors",
                contactPref === pref ? "border-accent bg-accent/10 text-foreground" : "border-line-strong text-fg-muted hover:border-fg-subtle",
              )}
            >
              <input type="radio" name="contactPref" value={pref} checked={contactPref === pref} onChange={() => setContactPref(pref)} className="accent-brand-orange" />
              {CONTACT_PREF_LABELS[pref]}
            </label>
          ))}
        </div>
      </fieldset>

      <Input id="link" label="Instagram or website (optional)" placeholder="@yourshop or yourshop.com" autoComplete="url" value={link} onChange={(e) => setLink(e.target.value)} maxLength={FEATURE_LIMITS.link} />
      <Textarea id="note" label="Anything we should know? (optional)" rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={FEATURE_LIMITS.note} />

      {/* People never see this; bots fill it in. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label htmlFor="website">Website</label>
        <input id="website" name="website" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
      </div>

      <label className="flex items-start gap-3 text-xs text-fg-muted leading-relaxed cursor-pointer">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 accent-brand-orange" />
        <span>
          NexGigs can contact me about being featured, by email, phone or text, using what I gave above.
          See our <a href="/privacy" className="text-accent-ink underline">privacy policy</a>.
        </span>
      </label>

      {error && <p className="text-sm text-danger" role="alert">{error}</p>}

      <Button type="submit" className="w-full" disabled={submitting}>
        {submitting ? <><Loader2 className="w-4 h-4 animate-spin" />Sending...</> : "Feature my business"}
      </Button>
    </form>
  );
}

function ThankYou({ sent, source }: { sent: FeatureRequested; source?: string }) {
  return (
    <div className="space-y-5" aria-live="polite">
      <div className="text-center space-y-3">
        <CheckCircle className="w-10 h-10 text-success mx-auto" />
        <h2 className="text-xl font-black text-foreground">Thanks. We&apos;ll be in touch.</h2>
        {!sent.inLaunchArea && (
          <p className="text-sm text-fg-muted">We&apos;re starting in the {LAUNCH_AREA_NAME} area.</p>
        )}
      </div>

      <div className="rounded-card border border-line bg-background p-4 space-y-3">
        <p className="text-sm text-foreground leading-relaxed">
          You don&apos;t need to join NexGigs to be featured. If you&apos;d like to sell on NexGigs too,
          you&apos;re welcome to join the Founding 100.
        </p>
        <Link href={foundersInviteHref(source)} className={buttonClasses({ variant: "outline", className: "w-full" })}>
          Join the Founding 100
        </Link>
      </div>
    </div>
  );
}
