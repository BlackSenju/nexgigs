"use client";

import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { loginSchema, type LoginInput } from "@/lib/validations/auth";
import { login } from "@/lib/actions/auth";
import { FORGOT_PASSWORD_PATH, safeNextPath, signUpPath } from "@/lib/route-access";
import { challengeMFA, verifyMFA } from "@/lib/actions/mfa";
import { ResendConfirmation } from "@/components/auth/resend-confirmation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { GoogleButton } from "@/components/ui/google-button";
import { Notice } from "@/components/ui/notice";
import Link from "next/link";
import { useRouter } from "next/navigation";

const TEXT_LINK =
  "rounded text-sm font-semibold text-foreground underline underline-offset-4 transition-colors hover:text-fg-muted";

/** Where the sign-in link was taking them (`/login?redirect=/orders/…`). */
function redirectParam(): string | null {
  return typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("redirect");
}

export default function LoginPage() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  // The email that signed in with the right password but isn't confirmed yet.
  const [unconfirmed, setUnconfirmed] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [mfaStep, setMfaStep] = useState(false);
  const [factorId, setFactorId] = useState<string | null>(null);
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState("");
  // Sent here by an email confirmation link that confirmed the email but
  // couldn't sign them in (lib/route-access CONFIRMED_SIGN_IN_PATH). Read
  // after mount so the server and browser render the same first page.
  const [confirmed, setConfirmed] = useState(false);
  const [next, setNext] = useState<string | null>(null);
  useEffect(() => {
    setNext(redirectParam());
    setConfirmed(new URLSearchParams(window.location.search).get("confirmed") === "1");
  }, []);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginInput>({
    resolver: zodResolver(loginSchema),
  });

  async function onSubmit(data: LoginInput) {
    setLoading(true);
    setError(null);
    setUnconfirmed(null);
    const result = await login(data, redirectParam());

    if (result?.mfaRequired && result.factorId) {
      // User has MFA — start challenge
      setFactorId(result.factorId);
      const challenge = await challengeMFA(result.factorId);
      if (challenge.error) {
        setError(challenge.error);
        setLoading(false);
        return;
      }
      setChallengeId(challenge.challengeId ?? null);
      setMfaStep(true);
      setLoading(false);
      return;
    }

    if (result?.error) {
      setError(result.error);
      if (result.needsConfirmation) setUnconfirmed(data.email);
      setLoading(false);
    }
  }

  async function onMFASubmit() {
    if (!factorId || !challengeId || !mfaCode) return;
    setLoading(true);
    setError(null);

    const result = await verifyMFA(factorId, challengeId, mfaCode);
    if (result.error) {
      setError(result.error);
      setLoading(false);
      return;
    }

    router.push(safeNextPath(redirectParam()));
  }

  // MFA Challenge step
  if (mfaStep) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="auth-title">Verify your sign-in</h1>
          <p className="mt-2 text-sm leading-6 text-fg-muted">
            Enter the six-digit code from your authenticator app.
          </p>
        </div>

        {error && <Notice tone="danger">{error}</Notice>}

        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!loading && mfaCode.length === 6) void onMFASubmit();
          }}
        >
          <Input
            id="mfaCode"
            label="Verification code"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="000000"
            maxLength={6}
            value={mfaCode}
            onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, ""))}
            className="tabular-nums"
          />
          <Button
            type="submit"
            size="lg"
            className="w-full"
            loading={loading}
            disabled={mfaCode.length !== 6}
          >
            {loading ? "Verifying…" : "Verify"}
          </Button>
        </form>

        <button
          type="button"
          onClick={() => {
            setMfaStep(false);
            setMfaCode("");
            setError(null);
          }}
          className={TEXT_LINK}
        >
          Back to sign in
        </button>
      </div>
    );
  }

  // Normal login form
  return (
    <div className="space-y-6">
      <div>
        <h1 className="auth-title">Sign in</h1>
        <p className="mt-2 text-sm leading-6 text-fg-muted">
          New to NexGigs?{" "}
          <Link href={signUpPath(next)} className={TEXT_LINK}>Create an account</Link>
        </p>
      </div>

      {error && <Notice tone="danger">{error}</Notice>}
      {unconfirmed && <ResendConfirmation key={unconfirmed} email={unconfirmed} next={next} />}
      {!error && confirmed && (
        <Notice tone="success">Your email is confirmed. Sign in below to finish setting up your account.</Notice>
      )}

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <Input
          id="email"
          label="Email"
          type="email"
          autoComplete="email"
          error={errors.email?.message}
          {...register("email")}
        />

        <Input
          id="password"
          label="Password"
          type="password"
          autoComplete="current-password"
          error={errors.password?.message}
          {...register("password")}
        />
        <p className="-mt-2 text-right">
          <Link href={FORGOT_PASSWORD_PATH} className={TEXT_LINK}>Forgot password?</Link>
        </p>

        <Button type="submit" size="lg" className="w-full" loading={loading}>
          {loading ? "Signing in…" : "Sign in"}
        </Button>
      </form>

      <div className="auth-divider">or</div>
      <GoogleButton next={next} />
    </div>
  );
}
