export type AuthAssurance = "satisfied" | "mfa_required" | "unavailable";

type AssuranceClient = {
  auth: {
    mfa: {
      getAuthenticatorAssuranceLevel(): Promise<{
        data: { currentLevel: string | null; nextLevel: string | null } | null;
        error: unknown;
      }>;
    };
  };
};

/**
 * A session may act as its user only after completing every MFA level that
 * Supabase says is available. Unknown responses fail closed instead of
 * turning an assurance outage into an authentication bypass.
 */
export async function getAuthAssurance(client: AssuranceClient): Promise<AuthAssurance> {
  try {
    const { data, error } = await client.auth.mfa.getAuthenticatorAssuranceLevel();
    if (error || !data) return "unavailable";

    if (data.currentLevel === "aal1" && data.nextLevel === "aal2") {
      return "mfa_required";
    }
    if (
      (data.currentLevel === "aal1" && data.nextLevel === "aal1")
      || (data.currentLevel === "aal2" && data.nextLevel === "aal2")
    ) {
      return "satisfied";
    }
    return "unavailable";
  } catch {
    return "unavailable";
  }
}
