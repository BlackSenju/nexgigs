import { z } from "zod";

/**
 * A plain message when a field wasn't filled in at all. Without it zod shows
 * its own "Invalid input: expected string, received undefined" for a field
 * the form never set (an untouched dropdown, say).
 */
const required = (message: string) => ({
  error: (issue: { input?: unknown }) => (issue.input === undefined || issue.input === null ? message : undefined),
});

/** The rules for a new password, at sign-up and when resetting one. */
const newPassword = z
  .string(required("Choose a password"))
  .min(8, "Password must be at least 8 characters")
  .regex(/[A-Z]/, "Password must contain an uppercase letter")
  .regex(/[0-9]/, "Password must contain a number");

export const signupSchema = z.object({
  email: z.string(required("Enter your email")).email("Please enter a valid email"),
  password: newPassword,
  firstName: z
    .string(required("First name is required"))
    .min(1, "First name is required")
    .max(50, "First name too long"),
  lastInitial: z
    .string(required("Last initial is required"))
    .min(1, "Last initial is required")
    .max(1, "Just the first letter of your last name"),
  city: z.string(required("City is required")).min(1, "City is required"),
  state: z.string(required("Choose your state")).min(2, "Choose your state").max(2, "Use state abbreviation"),
  zipCode: z
    .string(required("Zip code is required"))
    .min(5, "Zip code must be 5 digits")
    .max(5, "Zip code must be 5 digits")
    .regex(/^\d{5}$/, "Invalid zip code"),
  accountType: z.enum(["gigger", "poster"], required("Choose how you'll use NexGigs")),
});

export type SignupInput = z.infer<typeof signupSchema>;

export const loginSchema = z.object({
  email: z.string(required("Enter your email")).email("Please enter a valid email"),
  password: z.string(required("Password is required")).min(1, "Password is required"),
});

export type LoginInput = z.infer<typeof loginSchema>;

export const forgotPasswordSchema = z.object({
  email: z.string(required("Enter your email")).email("Please enter a valid email"),
});

export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z
  .object({
    password: newPassword,
    confirmPassword: z.string(required("Type the new password again")).min(1, "Type the new password again"),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "The two passwords don't match",
    path: ["confirmPassword"],
  });

export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
