"use client";

import { useEffect, useState } from "react";
import { Mail } from "lucide-react";
import { Notice } from "@/components/ui/notice";
import { getMarketingEmails, setMarketingEmails } from "@/lib/actions/email-preferences";

const FAILED = "We couldn't save that. Check your connection and try again.";

/** Turns the gig-match and weekly emails on or off. */
export function EmailPreferences() {
  const [on, setOn] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getMarketingEmails()
      .then((result) => (result.ok ? setOn(result.on) : setError(result.error)))
      .catch(() => setError("We couldn't load your email choice. Refresh the page to try again."));
  }, []);

  async function change(next: boolean) {
    setSaving(true);
    setError(null);
    try {
      const result = await setMarketingEmails(next);
      if (result.ok) setOn(result.on);
      else setError(result.error);
    } catch {
      setError(FAILED);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="p-4 rounded-xl bg-card border border-line mb-4">
      <h3 className="text-sm font-bold text-foreground mb-2 flex items-center gap-2">
        <Mail aria-hidden="true" className="w-4 h-4 text-accent-ink" /> Emails
      </h3>
      {/* Until we know the choice, an empty box would wrongly say these are off. */}
      {on === null ? (
        !error && <p className="text-sm text-fg-muted">Loading your choice...</p>
      ) : (
        <label className="flex min-h-11 cursor-pointer items-start gap-3 text-sm text-foreground">
          <input
            type="checkbox"
            checked={on}
            disabled={saving}
            onChange={(e) => change(e.target.checked)}
            className="mt-0.5 h-5 w-5 shrink-0 accent-brand-orange disabled:opacity-50"
          />
          <span>
            Gig matches and weekly news
            <span className="mt-0.5 block text-xs text-fg-muted">
              Emails about your own gigs, orders, messages and account always come.
            </span>
          </span>
        </label>
      )}
      {error && <Notice tone="danger" className="mt-3">{error}</Notice>}
    </div>
  );
}
