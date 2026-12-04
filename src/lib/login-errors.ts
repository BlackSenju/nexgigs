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

/**
 * What to tell someone whose sign-up was refused. Only the cases they can act
 * on get their own wording; everything else is a plain "try again".
 */
export function signupFailureMessage(error: { code?: string; status?: number; message?: string }): string {
  const code = error.code ?? "";
  const message = error.message ?? "";
  if (code === "user_already_exists" || /already registered/i.test(message)) {
    return "An account with this email already exists. Sign in instead.";
  }
  if (code === "weak_password" || /password should be/i.test(message)) {
    return "Choose a stronger password: at least 8 characters, and not one that's easy to guess.";
  }
  if (code === "email_address_invalid" || /invalid.*email|email.*invalid/i.test(message)) {
    return "That email address doesn't look right. Check it and try again.";
  }
  // Supabase couldn't send the confirmation email: its sending limit is for
  // the whole site, so this isn't something the person did.
  if (code === "over_email_send_rate_limit" || /email rate limit/i.test(message)) {
    return "We couldn't send your confirmation email just now. Please try again in a little while, or continue with Google.";
  }
  if (error.status === 429 || /rate.?limit/i.test(code) || /rate.?limit/i.test(message)) {
    return "Too many sign-up attempts. Please wait a few minutes and try again.";
  }
  return "We couldn't create your account right now. Please try again.";
}

/**
 * What to tell someone whose new password was refused on the reset page.
 * The reset link already signed them in, so naming the reason reveals nothing.
 */
export function passwordUpdateFailureMessage(error: { code?: string; status?: number; message?: string }): string {
  const code = error.code ?? "";
  const message = error.message ?? "";
  if (code === "same_password" || /different from the old password/i.test(message)) {
    return "That's your current password. Choose a new one.";
  }
  if (code === "weak_password" || /password should be/i.test(message)) {
    return "Choose a stronger password: at least 8 characters, and not one that's easy to guess.";
  }
  if (code === "session_not_found" || code === "session_expired" || error.status === 401 || /auth session missing/i.test(message)) {
    return "This reset link has expired. Ask for a new one below.";
  }
  if (error.status === 429 || /rate.?limit/i.test(code) || /rate.?limit/i.test(message)) {
    return "Too many tries. Please wait a few minutes and try again.";
  }
  return "We couldn't change your password right now. Please try again.";
}
