"use client";

import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { resetPasswordSchema, type ResetPasswordInput } from "@/lib/validations/auth";
import { passwordUpdateFailureMessage } from "@/lib/login-errors";
import { AFTER_SIGN_IN, FORGOT_PASSWORD_PATH } from "@/lib/route-access";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";

const TEXT_LINK =
  "rounded text-sm font-semibold text-foreground underline underline-offset-4 transition-colors hover:text-fg-muted";

type Stage = "checking" | "ready" | "expired" | "done";

/**
 * Opens a reset link and signs the person in just long enough to choose a
 * new password. Only a link opened on this page load counts: a signed-in
 * member who types this address in gets sent to ask for a link, so someone
 * at an unlocked phone can't change the password without the email.
 *
 * Takes both link styles: `?token_hash=…&type=recovery` (works on any
 * device; needs the Reset password email template to build it) and
 * Supabase's default `?code=…`, which only works in the browser that asked
 * for the link.
 */
export default function ResetPasswordPage() {
  const supabaseRef = useRef(createClient());
  const startedRef = useRef(false);
  const [stage, setStage] = useState<Stage>("checking");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // The account the link signed in to. Shown on the form, so a link someone
  // else sent (for their own account) can't quietly sign you in as them.
  const [accountEmail, setAccountEmail] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ResetPasswordInput>({
    resolver: zodResolver(resetPasswordSchema),
  });

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    const supabase = supabaseRef.current;
    const params = new URLSearchParams(window.location.search);
    const tokenHash = params.get("token_hash");
    const code = params.get("code");

    async function openLink() {
      try {
        let email: string | undefined;
        if (tokenHash && params.get("type") === "recovery") {
          const { data, error: verifyError } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: "recovery" });
          if (verifyError) throw verifyError;
          email = data.user?.email;
        } else if (code) {
          const { data, error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
          if (exchangeError) throw exchangeError;
          email = data.user?.email;
        } else {
          setStage("expired");
          return;
        }
        if (!email) throw new Error("reset link signed in to no account");
        setAccountEmail(email);
        // Keep the one-time code out of the address bar and history.
        window.history.replaceState(null, "", window.location.pathname);
        setStage("ready");
      } catch {
        setStage("expired");
      }
    }
    void openLink();
  }, []);

  async function onSubmit(data: ResetPasswordInput) {
    setLoading(true);
    setError(null);
    const supabase = supabaseRef.current;
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password: data.password });
      if (updateError) {
        setError(passwordUpdateFailureMessage(updateError));
        return;
      }
      // Whoever had the old password is signed out everywhere else.
      await supabase.auth.signOut({ scope: "others" }).catch(() => null);
      setStage("done");
    } catch {
      setError("We couldn't change your password right now. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  if (stage === "checking") {
    return (
      <div className="flex flex-col items-center gap-4 py-10" role="status">
        <div className="h-10 w-10 animate-spin rounded-full border-2 border-brand-orange/30 border-t-brand-orange" />
        <p className="text-sm text-fg-muted">Opening your reset link…</p>
      </div>
    );
  }

  if (stage === "expired") {
    return (
      <div className="space-y-6">
        <h1 className="auth-title">This link didn&apos;t work</h1>
        <Notice tone="danger">
          Reset links work once, for one hour, in the browser you asked from. This one has expired, was already used, or was opened somewhere else.
        </Notice>
        <Link href={FORGOT_PASSWORD_PATH} className={TEXT_LINK}>Send me a new link</Link>
      </div>
    );
  }

  if (stage === "done") {
    return (
      <div className="space-y-6">
        <h1 className="auth-title">Password changed</h1>
        <Notice tone="success">
          Your new password is set and you&apos;re signed in. Any other device that was signed in has been signed out.
        </Notice>
        <Button size="lg" className="w-full" onClick={() => window.location.replace(AFTER_SIGN_IN)}>
          Continue to NexGigs
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="auth-title">Choose a new password</h1>
        <p className="mt-2 text-sm leading-6 text-fg-muted">
          For the account <span className="font-semibold text-foreground">{accountEmail}</span>.
          At least 8 characters, with an uppercase letter and a number.
        </p>
        <p className="mt-2 text-sm leading-6 text-fg-muted">
          Not your email? Don&apos;t continue. Close this page; someone may have sent you their link.
        </p>
      </div>

      {error && <Notice tone="danger">{error}</Notice>}

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <Input
          id="password"
          label="New password"
          type="password"
          autoComplete="new-password"
          error={errors.password?.message}
          {...register("password")}
        />
        <Input
          id="confirmPassword"
          label="Type it again"
          type="password"
          autoComplete="new-password"
          error={errors.confirmPassword?.message}
          {...register("confirmPassword")}
        />
        <Button type="submit" size="lg" className="w-full" loading={loading}>
          {loading ? "Saving…" : "Save new password"}
        </Button>
      </form>
    </div>
  );
}
