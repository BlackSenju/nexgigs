"use client";

import { createClient } from "@/lib/supabase/client";
import { useState } from "react";
import { rememberNextPath } from "@/lib/after-auth";
import { buttonClasses } from "@/components/ui/button";

export function GoogleButton({
  accountType,
  next,
  label = "Continue with Google",
}: {
  accountType?: "gigger" | "poster";
  /** The page to come back to; home when there is none. */
  next?: string | null;
  label?: string;
}) {
  const [loading, setLoading] = useState(false);

  async function handleGoogleAuth() {
    setLoading(true);
    // Also clears a page left over from an earlier, unfinished sign-in.
    rememberNextPath(next);

    // Store account type for the callback to pick up
    if (accountType) {
      sessionStorage.setItem("nexgigs_account_type", accountType);
    }

    const supabase = createClient();
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/auth/callback`,
      },
    });

    if (error) {
      setLoading(false);
    }
  }

  return (
    <button
      type="button"
      onClick={handleGoogleAuth}
      disabled={loading}
      aria-busy={loading || undefined}
      className={buttonClasses({ variant: "outline", size: "lg", className: "w-full gap-3" })}
    >
      <svg aria-hidden="true" className="h-4 w-4" viewBox="0 0 24 24">
        <path
          d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 01-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z"
          fill="#4285F4"
        />
        <path
          d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
          fill="#34A853"
        />
        <path
          d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
          fill="#FBBC05"
        />
        <path
          d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
          fill="#EA4335"
        />
      </svg>
      {loading ? "Connecting…" : label}
    </button>
  );
}
