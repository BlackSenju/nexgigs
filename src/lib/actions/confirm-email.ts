"use server";

import { headers } from "next/headers";
import { clientAddress, withinLimits } from "@/lib/request-limits";
import { authCallbackUrl } from "@/lib/route-access";
import { describeError } from "@/lib/safe-error";
import { createClient } from "@/lib/supabase/server";
import { forgotPasswordSchema } from "@/lib/validations/auth";

/**
 * Emails the sign-up confirmation link again. The answer is the same whether
 * or not the email has an account waiting, so it can't be used to find out
 * who's a member; only a limit hit or a bad email address is reported.
 */
export async function resendConfirmation(input: string): Promise<{ sent: true } | { error: string }> {
  const parsed = forgotPasswordSchema.safeParse({ email: input });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const email = parsed.data.email.trim().toLowerCase();

  const requestHeaders = await headers();
  const allowed = await withinLimits([
    ["confirmEmailPerEmail", email],
    ["confirmEmailPerIp", clientAddress(requestHeaders)],
  ]);
  if (!allowed) return { error: "You've asked for a few links already. Please wait 15 minutes and try again." };

  const { error } = await createClient().auth.resend({
    type: "signup",
    email,
    options: {
      emailRedirectTo: authCallbackUrl(
        requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host"),
        requestHeaders.get("x-forwarded-proto"),
      ),
    },
  });
  // Logged for us: a refusal here would say that the account exists.
  if (error) console.error(`[auth.resendConfirmation] ${describeError(error)}`);
  return { sent: true };
}
