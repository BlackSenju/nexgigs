"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { forgotPasswordSchema, type ForgotPasswordInput } from "@/lib/validations/auth";
import { requestPasswordReset } from "@/lib/actions/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";

const TEXT_LINK =
  "rounded text-sm font-semibold text-foreground underline underline-offset-4 transition-colors hover:text-fg-muted";

/** Asks for a password reset link. Says the same thing whether or not the email has an account. */
export default function ForgotPasswordPage() {
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ForgotPasswordInput>({
    resolver: zodResolver(forgotPasswordSchema),
  });

  async function onSubmit(data: ForgotPasswordInput) {
    setLoading(true);
    setError(null);
    try {
      const result = await requestPasswordReset(data);
      if ("error" in result) {
        setError(result.error);
        return;
      }
      setSentTo(data.email.trim());
    } catch {
      setError("We couldn't send the link right now. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  if (sentTo) {
    return (
      <div className="space-y-6">
        <h1 className="auth-title">Check your email</h1>
        <Notice tone="success" title="Reset link on its way">
          If {sentTo} has a NexGigs account, we&apos;ve sent it a link to choose a new password. The link works for one hour.
        </Notice>
        <p className="text-sm leading-6 text-fg-muted">
          Nothing there? Check your spam folder, or{" "}
          <button type="button" onClick={() => setSentTo(null)} className={TEXT_LINK}>try another email</button>.
          {" "}Remembered it?{" "}
          <Link href="/login" className={TEXT_LINK}>Sign in</Link>
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="auth-title">Forgot your password?</h1>
        <p className="mt-2 text-sm leading-6 text-fg-muted">
          Enter the email you signed up with and we&apos;ll send you a link to choose a new one.
        </p>
      </div>

      {error && <Notice tone="danger">{error}</Notice>}

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <Input
          id="email"
          label="Email"
          type="email"
          autoComplete="email"
          error={errors.email?.message}
          {...register("email")}
        />
        <Button type="submit" size="lg" className="w-full" loading={loading}>
          {loading ? "Sending…" : "Send reset link"}
        </Button>
      </form>

      <p className="text-sm leading-6 text-fg-muted">
        Signed up with Google? Use{" "}
        <Link href="/login" className={TEXT_LINK}>Continue with Google</Link> instead; there&apos;s no NexGigs password to reset.
      </p>
    </div>
  );
}
