"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { signupSchema, type SignupInput } from "@/lib/validations/auth";
import { signup } from "@/lib/actions/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { StateSelect } from "@/components/ui/state-select";
import { CityInput } from "@/components/ui/city-input";
import { GoogleButton } from "@/components/ui/google-button";
import Link from "next/link";

export default function SignupPage() {
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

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
    const result = await signup({ ...data, accountType: "gigger" });
    if (result?.error) {
      setError(result.error);
      setLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="auth-title">Create an account</h1>
        <p className="mt-2 text-sm leading-6 text-zinc-400">
          Already have an account?{" "}
          <Link href="/login" className="font-semibold text-brand-accent hover:underline">Sign in</Link>
        </p>
      </div>

        {error && (
          <div role="alert" className="auth-error">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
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
            aria-describedby="password-hint"
            error={errors.password?.message}
            {...register("password")}
          />
          <p id="password-hint" className="text-xs leading-5 text-zinc-400">
            Use at least 8 characters, including an uppercase letter and a number.
          </p>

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

          <div className="grid grid-cols-2 gap-3">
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

          <Button type="submit" size="lg" className="w-full" disabled={loading}>
            {loading ? "Creating account…" : "Create account"}
          </Button>
        </form>
        <div className="auth-divider">or</div>
        <GoogleButton accountType="gigger" />
        <p className="text-xs leading-5 text-zinc-400">
          By creating an account, you agree to the{" "}
          <Link href="/terms" className="text-zinc-200 underline underline-offset-2">Terms of Service</Link>
          {" "}and{" "}
          <Link href="/privacy" className="text-zinc-200 underline underline-offset-2">Privacy Policy</Link>.
          NexGigs is a marketplace and does not employ or endorse its users.
        </p>
    </div>
  );
}
