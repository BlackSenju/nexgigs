"use client";

import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { signupSchema, type SignupInput } from "@/lib/validations/auth";
import { signup } from "@/lib/actions/auth";
import { rememberNextPath } from "@/lib/after-auth";
import { signInPath } from "@/lib/route-access";
import { ResendConfirmation } from "@/components/auth/resend-confirmation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { StateSelect } from "@/components/ui/state-select";
import { CityInput } from "@/components/ui/city-input";
import { GoogleButton } from "@/components/ui/google-button";
import { Notice } from "@/components/ui/notice";
import Link from "next/link";

const TEXT_LINK =
  "rounded font-semibold text-foreground underline underline-offset-4 transition-colors hover:text-fg-muted";
const LEGAL_LINK = "rounded text-foreground underline underline-offset-2 hover:text-fg-muted";

export default function SignupPage() {
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // Set when the account exists but the email still needs confirming.
  const [sentTo, setSentTo] = useState<string | null>(null);
  // The page they were on (`/signup?redirect=/jobs/…`). Read after mount so
  // the server and browser render the same first page.
  const [next, setNext] = useState<string | null>(null);
  useEffect(() => {
    setNext(new URLSearchParams(window.location.search).get("redirect"));
  }, []);

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors },
  } = useForm<SignupInput>({
    resolver: zodResolver(signupSchema),
    // Default to "gigger" but auth action marks users as BOTH gigger + poster
    defaultValues: { accountType: "gigger" },
  });

  async function onSubmit(data: SignupInput) {
    setLoading(true);
    setError(null);
    // All new members get both gigger + poster access
    const result = await signup({ ...data, accountType: "gigger" }, next);
    if (result && "checkEmail" in result) {
      // The confirmation link opens the auth return page, which picks this up.
      rememberNextPath(next);
      setSentTo(data.email);
      setLoading(false);
      return;
    }
    if (result?.error) {
      setError(result.error);
      setLoading(false);
    }
  }

  if (sentTo) {
    return (
      <div className="space-y-6">
        <h1 className="auth-title">Check your email</h1>
        <Notice tone="success" title="One more step">
          We sent a link to {sentTo}. Open it to confirm your email and finish signing up.
        </Notice>
        <ResendConfirmation email={sentTo} next={next} justSent />
        <p className="text-sm leading-6 text-fg-muted">
          Nothing there? Check your spam folder. Already confirmed?{" "}
          <Link href={signInPath(next)} className={TEXT_LINK}>Sign in</Link>
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="auth-title">Create an account</h1>
        <p className="mt-2 text-sm leading-6 text-fg-muted">
          Already have an account?{" "}
          <Link href={signInPath(next)} className={TEXT_LINK}>Sign in</Link>
        </p>
      </div>

      {error && <Notice tone="danger">{error}</Notice>}

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <div className="grid grid-cols-2 gap-4">
          <Input
            id="firstName"
            label="First name"
            autoComplete="given-name"
            error={errors.firstName?.message}
            {...register("firstName")}
          />
          <Input
            id="lastInitial"
            label="Last initial"
            maxLength={1}
            error={errors.lastInitial?.message}
            {...register("lastInitial")}
          />
        </div>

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
          autoComplete="new-password"
          hint="Use at least 8 characters, including an uppercase letter and a number."
          error={errors.password?.message}
          {...register("password")}
        />

        <CityInput
          id="city"
          label="City"
          value={watch("city") ?? ""}
          onChange={(val) => setValue("city", val, { shouldValidate: true })}
          onSelect={(result) => {
            if (result.state) setValue("state", result.state, { shouldValidate: true });
            if (result.zipCode) setValue("zipCode", result.zipCode, { shouldValidate: true });
          }}
          state={watch("state")}
          error={errors.city?.message}
          placeholder="Start typing your city..."
        />

        <div className="grid grid-cols-2 gap-4">
          <StateSelect
            id="state"
            label="State"
            value={watch("state") ?? ""}
            onChange={(val) => setValue("state", val, { shouldValidate: true })}
            error={errors.state?.message}
          />
          <Input
            id="zipCode"
            label="ZIP code"
            inputMode="numeric"
            autoComplete="postal-code"
            maxLength={5}
            error={errors.zipCode?.message}
            {...register("zipCode")}
          />
        </div>

        <Button type="submit" size="lg" className="w-full" loading={loading}>
          {loading ? "Creating account…" : "Create account"}
        </Button>
      </form>

      <div className="auth-divider">or</div>
      <GoogleButton accountType="gigger" next={next} />

      <p className="text-xs leading-5 text-fg-muted">
        By creating an account, you agree to the{" "}
        <Link href="/terms" className={LEGAL_LINK}>Terms of Service</Link>
        {" "}and{" "}
        <Link href="/privacy" className={LEGAL_LINK}>Privacy Policy</Link>.
        NexGigs is a marketplace and does not employ or endorse its users.
      </p>
    </div>
  );
}
