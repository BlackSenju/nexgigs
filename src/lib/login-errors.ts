/**
 * Turns a Supabase sign-in error into a reason for the audit log and a
 * message for the person signing in.
 *
 * Supabase only reports "email_not_confirmed" after the password has been
 * checked, so saying so does not reveal whether an email has an account.
 */
export type LoginFailureReason =
  | "invalid_credentials"
  | "email_not_confirmed"
  | "rate_limited"
  | "unknown";

export const LOGIN_FAILURE_MESSAGES: Readonly<Record<LoginFailureReason, string>> = {
  invalid_credentials: "Invalid email or password",
  email_not_confirmed:
    "Please confirm your email first. Check your inbox for the link we sent when you signed up.",
  rate_limited: "Too many sign-in attempts. Please wait a few minutes and try again.",
  unknown: "We couldn't sign you in right now. Please try again.",
};

export function loginFailureReason(error: {
  code?: string;
  status?: number;
  message?: string;
}): LoginFailureReason {
  const code = error.code ?? "";
  const message = error.message ?? "";
  if (code === "email_not_confirmed" || /email not confirmed/i.test(message)) {
    return "email_not_confirmed";
  }
  if (code === "invalid_credentials" || /invalid login credentials/i.test(message)) {
    return "invalid_credentials";
  }
  if (error.status === 429 || code === "over_request_rate_limit") return "rate_limited";
  return "unknown";
}
