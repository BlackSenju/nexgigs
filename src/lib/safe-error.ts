// Keeps raw error text on the server. Database and payment errors can name
// tables, columns, constraints, keys and account IDs, so people are shown a
// plain sentence and the detail goes to the server log.

export const GENERIC_ERROR = "Something went wrong on our side. Please try again.";

interface ErrorLike {
  name?: unknown;
  code?: unknown;
  status?: unknown;
  message?: unknown;
}

/** A one-line description for the log: enough to find the cause, nothing for a browser. */
export function describeError(error: unknown): string {
  if (error === null || error === undefined) return "no error object";
  if (typeof error === "string") return error.slice(0, 500);
  const e = error as ErrorLike;
  const parts = [
    typeof e.name === "string" && e.name !== "Error" ? e.name : null,
    e.code !== undefined && e.code !== null ? `code=${String(e.code)}` : null,
    e.status !== undefined && e.status !== null ? `status=${String(e.status)}` : null,
    typeof e.message === "string" ? e.message.slice(0, 500) : null,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(" ") : "unknown error";
}

/**
 * Logs what went wrong and returns the sentence to show instead.
 *
 * @param scope   Where it happened, e.g. "jobs.create". Shown in the log only.
 * @param error   The caught or returned error.
 * @param message What the person sees. Say what failed and what to do.
 */
export function safeError(scope: string, error: unknown, message: string = GENERIC_ERROR): string {
  console.error(`[${scope}] ${describeError(error)}`);
  return message;
}
