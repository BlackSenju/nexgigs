"use server";

import { createClient } from "@/lib/supabase/server";
import { linkFounderAccount } from "@/lib/founder-link";
import { createAdminClient } from "@/lib/supabase/admin";
import { redirect } from "next/navigation";
import {
  signupSchema,
  loginSchema,
  forgotPasswordSchema,
  type SignupInput,
  type LoginInput,
  type ForgotPasswordInput,
} from "@/lib/validations/auth";
import { notifyDiscord } from "@/lib/discord";
import { notifyAdmin } from "@/lib/admin-notify";
import { sendEmail, welcomeEmail } from "@/lib/email";
import { markWelcomePending } from "@/lib/welcome-on-confirm";
import { logAuditEvent } from "@/lib/audit";
import { LOGIN_FAILURE_MESSAGES, loginFailureReason, signupFailureMessage } from "@/lib/login-errors";
import { authCallbackUrl, passwordResetUrl, safeNextPath } from "@/lib/route-access";
import { headers } from "next/headers";
import { clientAddress, limitKey, withinLimits } from "@/lib/request-limits";
import { describeError, safeError } from "@/lib/safe-error";

/** `next` is the page they signed up from; only paths on this site are followed. */
export async function signup(input: SignupInput, next?: string | null) {
  const parsed = signupSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0].message };
  }

  // Limited per email and per network address, counted across all servers.
  const signupAllowed = await withinLimits([
    ["signupPerEmail", parsed.data.email],
    ["signupPerIp", clientAddress(headers())],
  ]);
  if (!signupAllowed) {
    return { error: "Too many sign-up attempts. Please wait a few minutes and try again." };
  }

  const supabase = createClient();
  const requestHeaders = headers();
  const { data, error: signUpError } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    // The confirmation link comes back to this site, like Google sign-in does.
    options: {
      emailRedirectTo: authCallbackUrl(
        requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host"),
        requestHeaders.get("x-forwarded-proto"),
      ),
    },
  });

  if (signUpError) {
    console.error(`[auth.signup] ${describeError(signUpError)}`);
    return { error: signupFailureMessage(signUpError) };
  }

  if (!data.user) {
    return { error: "Failed to create account" };
  }

  const displayName = `${parsed.data.firstName} ${parsed.data.lastInitial.toUpperCase()}.`;

  // Use admin client for profile creation — bypasses RLS since
  // the new user is not yet authenticated when signup runs.
  // Wrap in try-catch so a missing service role key returns a clean error.
  let admin;
  try {
    admin = createAdminClient();
  } catch (err) {
    return { error: safeError("auth.signup.admin", err, "We couldn't finish setting up your account. Please try again, or contact support if it keeps happening.") };
  }

  // Create profile (idempotent — upsert in case row already exists)
  const { error: profileError } = await admin
    .from("nexgigs_profiles")
    .upsert({
      id: data.user.id,
      first_name: parsed.data.firstName,
      last_initial: parsed.data.lastInitial.toUpperCase(),
      city: parsed.data.city,
      state: parsed.data.state.toUpperCase(),
      zip_code: parsed.data.zipCode,
      // All new members get full access — can both earn (gigger) and hire (poster)
      is_gigger: true,
      is_poster: true,
    }, { onConflict: "id" });

  if (profileError) {
    return { error: safeError("auth.signup.profile", profileError, "We couldn't finish setting up your account. Please try again, or contact support if it keeps happening.") };
  }

  // Create activity (finished gigs) and ratings records — try insert, ignore if already exists
  await Promise.all([
    admin
      .from("nexgigs_user_xp")
      .insert({ user_id: data.user.id })
      .then(() => null, () => null),
    admin
      .from("nexgigs_user_ratings")
      .insert({ user_id: data.user.id })
      .then(() => null, () => null),
  ]);

  // Capture the user id for closures below (TypeScript narrows lose
  // through IIFE boundaries)
  const newUserId = data.user.id;
  // No session means the email still has to be confirmed.
  const signedInNow = Boolean(data.session);

  // AWAIT admin notifications BEFORE redirect — fire-and-forget doesn't
  // work reliably in Next.js server actions because redirect() throws
  // immediately and the function context is destroyed.
  await Promise.all([
    // Discord + email to admin
    (async () => {
      const result = await notifyAdmin({
        eventType: "new_signup",
        title: `New User: ${displayName}`,
        description: `${parsed.data.email} just created a NexGigs account.`,
        metadata: {
          email: parsed.data.email,
          name: displayName,
          accountType: parsed.data.accountType,
          city: parsed.data.city,
          state: parsed.data.state.toUpperCase(),
          provider: "email",
          userId: newUserId,
        },
      });
      if (!result.discord.sent) {
        console.error("[signup] Discord failed:", result.discord.error);
      }
      if (!result.email.sent) {
        console.error("[signup] Email failed:", result.email.error);
      }
    })(),
    // Welcome email to the user: now if sign-up signed them in, otherwise
    // once they confirm their email (lib/welcome-on-confirm). Its buttons
    // need a signed-in member.
    (async () => {
      if (!signedInNow) {
        await markWelcomePending(admin, newUserId);
        return;
      }
      try {
        const email = welcomeEmail(parsed.data.firstName);
        await sendEmail(parsed.data.email, email.subject, email.html);
      } catch (err) {
        console.error("[signup] Welcome email failed:", err);
      }
    })(),
    // Founding member badge, when they signed up on /founders with this email.
    linkFounderAccount(newUserId),
    logAuditEvent(newUserId, "auth.signup", "user", newUserId, {
      accountType: parsed.data.accountType,
      city: parsed.data.city,
      state: parsed.data.state,
    }).catch(() => null),
  ]);

  // No session yet means the email has to be confirmed first. Say so on the
  // sign-up page instead of sending them home signed out.
  if (!signedInNow) return { checkEmail: true as const };

  redirect(safeNextPath(next));
}

/**
 * Create or upsert the profile for an OAuth (Google) signup.
 * Called from the OAuth callback page after exchangeCodeForSession.
 *
 * Uses the admin client to bypass RLS and verifies the requesting user
 * matches the userId being created so randos can't create profiles for
 * other people.
 */
export async function ensureOAuthProfile(input: {
  firstName: string;
  lastInitial: string;
  accountType?: "gigger" | "poster";
}) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Not authenticated" };

  // Try to create admin client. If service role key is missing/invalid,
  // return a clean error instead of throwing (which can hang the server action)
  let admin;
  try {
    admin = createAdminClient();
  } catch (err) {
    return { error: safeError("auth.ensureProfile.admin", err, "We couldn't finish setting up your account. Please try again, or contact support if it keeps happening.") };
  }

  // Check if profile already exists
  const { data: existing, error: selectError } = await admin
    .from("nexgigs_profiles")
    .select("id")
    .eq("id", user.id)
    .maybeSingle();

  if (selectError) {
    return { error: safeError("auth.ensureProfile.lookup", selectError, "We couldn't finish setting up your account. Please try again, or contact support if it keeps happening.") };
  }

  if (existing) {
    // A returning Google sign-in: pick up founder perks if they joined /founders since.
    await linkFounderAccount(user.id);
    return { success: true, alreadyExists: true };
  }

  const firstName = input.firstName?.trim() || (user.email?.split("@")[0] ?? "User");
  const lastInitial = (input.lastInitial?.trim() || "X").charAt(0).toUpperCase();

  // Create profile
  const { error: profileError } = await admin
    .from("nexgigs_profiles")
    .insert({
      id: user.id,
      first_name: firstName,
      last_initial: lastInitial,
      city: "",
      state: "",
      zip_code: "",
      is_gigger: true,
      is_poster: true,
    });

  if (profileError) {
    return { error: safeError("auth.ensureProfile.create", profileError, "We couldn't finish setting up your account. Please try again, or contact support if it keeps happening.") };
  }

  // Create activity (finished gigs) and ratings rows (best-effort)
  await Promise.all([
    admin.from("nexgigs_user_xp").insert({ user_id: user.id }).then(() => null, () => null),
    admin.from("nexgigs_user_ratings").insert({ user_id: user.id }).then(() => null, () => null),
  ]);

  // Discord + email admin notification + welcome email + audit log
  const displayName = `${firstName} ${lastInitial}.`;
  const [notifyResult] = await Promise.all([
    notifyAdmin({
      eventType: "new_signup",
      title: `New User: ${displayName}`,
      description: `${user.email} just created a NexGigs account via Google.`,
      metadata: {
        email: user.email ?? "",
        name: displayName,
        accountType: input.accountType ?? "gigger",
        provider: "google",
        userId: user.id,
      },
    }),
    // Welcome email to the new user
    (async () => {
      if (!user.email) return;
      try {
        const email = welcomeEmail(firstName);
        await sendEmail(user.email, email.subject, email.html);
      } catch (err) {
        console.error("[ensureOAuthProfile] Welcome email failed:", err);
      }
    })(),
    logAuditEvent(user.id, "auth.signup", "user", user.id, {
      accountType: input.accountType ?? "gigger",
      provider: "google",
    }).catch(() => null),
    linkFounderAccount(user.id),
  ]);

  if (!notifyResult.discord.sent) {
    console.error("[ensureOAuthProfile] Discord failed:", notifyResult.discord.error);
  }
  if (!notifyResult.email.sent) {
    console.error("[ensureOAuthProfile] Email failed:", notifyResult.email.error);
  }

  return { success: true };
}

/** `next` is where the sign-in link was taking them; only paths on this site are followed. */
export async function login(input: LoginInput, next?: string | null) {
  const parsed = loginSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0].message };
  }

  // Limited per email and per network address, counted across all servers.
  const address = clientAddress(headers());
  const loginAllowed = await withinLimits([
    // Unknown address: fall back to the email alone rather than skip the tight limit.
    ["loginPerEmailAndIp", address === "unknown" ? parsed.data.email : `${parsed.data.email}|${address}`],
    ["loginPerEmail", parsed.data.email],
    ["loginPerIp", address],
  ]);
  if (!loginAllowed) {
    await logAuditEvent(null, "auth.failed_login", "user", undefined, {
      emailHash: limitKey("audit", parsed.data.email),
      reason: "rate_limited",
    });
    await notifyDiscord("security_alert", {
      message: `Rate limit hit for login: ${parsed.data.email}`,
      user: parsed.data.email,
    });
    return {
      error: "Too many login attempts. Please try again in 15 minutes.",
    };
  }

  const supabase = createClient();
  const { data, error } = await supabase.auth.signInWithPassword({
    email: parsed.data.email,
    password: parsed.data.password,
  });

  if (error) {
    const reason = loginFailureReason(error);
    await logAuditEvent(null, "auth.failed_login", "user", undefined, {
      emailHash: limitKey("audit", parsed.data.email),
      reason,
    });
    // Only known once the password was right, so offering a new link gives nothing away.
    return { error: LOGIN_FAILURE_MESSAGES[reason], needsConfirmation: reason === "email_not_confirmed" };
  }

  // Check if user has MFA enabled
  const { data: factors } = await supabase.auth.mfa.listFactors();
  const verifiedFactors = factors?.totp?.filter(
    (f) => f.status === "verified"
  );

  if (verifiedFactors && verifiedFactors.length > 0) {
    // User has MFA — redirect to MFA challenge page
    return { mfaRequired: true, factorId: verifiedFactors[0].id };
  }

  // Fire-and-forget: audit log
  const userId = data.user?.id;
  if (userId) {
    logAuditEvent(userId, "auth.login", "user", userId).catch(() => {});
    // Awaited: redirect() ends the action, and this must finish first. It never throws.
    await linkFounderAccount(userId);
  }

  redirect(safeNextPath(next));
}

export async function logout() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (user) {
    logAuditEvent(user.id, "auth.logout", "user", user.id).catch(() => {});
  }

  await supabase.auth.signOut();
  redirect("/");
}

/**
 * Emails a password reset link. The answer is the same whether or not the
 * email has an account, so this page can't be used to find out who's a
 * member; only a limit hit or a bad email address is reported.
 */
export async function requestPasswordReset(
  input: ForgotPasswordInput,
): Promise<{ sent: true } | { error: string }> {
  const parsed = forgotPasswordSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0].message };
  }
  const email = parsed.data.email.trim().toLowerCase();

  const requestHeaders = headers();
  const allowed = await withinLimits([
    ["passwordResetPerEmail", email],
    ["passwordResetPerIp", clientAddress(requestHeaders)],
  ]);
  if (!allowed) {
    return { error: "Too many reset requests. Please wait a few minutes and try again." };
  }

  const supabase = createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: passwordResetUrl(
      requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host"),
      requestHeaders.get("x-forwarded-proto"),
    ),
  });
  if (error) {
    // Logged for us; the person still sees the usual "check your email".
    console.error(`[auth.passwordReset] ${describeError(error)}`);
  }
  return { sent: true };
}
