"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { resendConfirmation } from "@/lib/actions/confirm-email";
import { rememberNextPath } from "@/lib/after-auth";

/** Supabase sends one address at most one link a minute, and drops anything sooner. */
const WAIT_SECONDS = 60;

/** Sends the sign-up confirmation link again, for someone who never got it or let it expire. */
export function ResendConfirmation({ email, next, justSent = false }: {
  email: string;
  /** The page they signed up from; the link brings them back to it. */
  next: string | null;
  /** A link went out moments ago, so the first wait starts now. */
  justSent?: boolean;
}) {
  const [wait, setWait] = useState(justSent ? WAIT_SECONDS : 0);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  async function send() {
    setSending(true);
    setError(null);
    setSent(false);
    try {
      const result = await resendConfirmation(email);
      if ("error" in result) {
        setError(result.error);
      } else {
        rememberNextPath(next);
        setSent(true);
        setWait(WAIT_SECONDS);
      }
    } catch {
      setError("We couldn't send the link right now. Please try again.");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="space-y-3">
      <div aria-live="polite">
        {error && <Notice tone="danger">{error}</Notice>}
        {sent && (
          <Notice tone="success" title="New link requested">
            If {email} still needs confirming, a new link should arrive in a few minutes. Use the newest one, and check your spam folder.
          </Notice>
        )}
      </div>
      <Button type="button" variant="outline" className="w-full" loading={sending} disabled={sending || wait > 0} onClick={send}>
        {wait > 0 ? `Send another link in ${wait}s` : "Send the link again"}
      </Button>
    </div>
  );
}
