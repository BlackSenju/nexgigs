"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { loginSchema, type LoginInput } from "@/lib/validations/auth";
import { login } from "@/lib/actions/auth";
import { challengeMFA, verifyMFA } from "@/lib/actions/mfa";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { GoogleButton } from "@/components/ui/google-button";
import Link from "next/link";
import { useRouter } from "next/navigation";

export default function LoginPage() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [mfaStep, setMfaStep] = useState(false);
  const [factorId, setFactorId] = useState<string | null>(null);
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState("");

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
    const result = await login(data);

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

    router.push("/dashboard");
  }

  // MFA Challenge step
  if (mfaStep) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="auth-title">Verify your sign-in</h1>
          <p className="mt-2 text-sm leading-6 text-zinc-400">
            Enter the six-digit code from your authenticator app.
          </p>
        </div>

          {error && (
            <div role="alert" className="auth-error">
              {error}
            </div>
          )}

          <form className="space-y-4" onSubmit={(event) => {
            event.preventDefault();
            if (!loading && mfaCode.length === 6) void onMFASubmit();
          }}>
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
            />
            <Button
              type="submit"
              size="lg"
              className="w-full"
              disabled={loading || mfaCode.length !== 6}
            >
              {loading ? "Verifying..." : "Verify"}
            </Button>
          </form>

          <button
            onClick={() => {
              setMfaStep(false);
              setMfaCode("");
              setError(null);
            }}
            className="rounded text-sm font-medium text-zinc-300 hover:text-white"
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
        <p className="mt-2 text-sm leading-6 text-zinc-400">
          New to NexGigs?{" "}
          <Link href="/signup" className="font-semibold text-brand-accent hover:underline">Create an account</Link>
        </p>
      </div>

        {error && (
          <div role="alert" className="auth-error">
            {error}
          </div>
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

          <Button type="submit" size="lg" className="w-full" disabled={loading}>
            {loading ? "Signing in…" : "Sign in"}
          </Button>

        </form>
        <div className="auth-divider">or</div>
        <GoogleButton />
    </div>
  );
}
