import "server-only";

import { safeError } from "@/lib/safe-error";
import { createAdminClient } from "@/lib/supabase/admin";

export interface AiCall {
  /** The AI feature, as in ai-limits.ts. */
  feature: string;
  /** How it ended, e.g. "drafted" or "needs_more". Calls that came to nothing cost money too. */
  outcome: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
}

/**
 * Keeps what one AI call used, so the real cost of a feature can be added up
 * (table nexgigs_ai_calls). It holds no member and no text. Saving is best
 * effort: a failure is logged and never reaches the member.
 */
export async function recordAiTokens(call: AiCall): Promise<void> {
  try {
    const { error } = await createAdminClient().from("nexgigs_ai_calls").insert({
      feature: call.feature,
      outcome: call.outcome,
      model: call.model,
      input_tokens: call.inputTokens,
      output_tokens: call.outputTokens,
    });
    if (error) safeError("aiTokens.record", error, "");
  } catch (error) {
    safeError("aiTokens.record", error, "");
  }
}
