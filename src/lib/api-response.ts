// One shape for every API error, so a page can always read `error` (a
// sentence safe to show) and `code` (a stable word to branch on):
//
//   { "error": "You're doing that too often. ...", "code": "rate_limited" }
//
// Success bodies keep the fields each route already returns.
// The message is always written here or by the caller; raw database or
// payment error text never goes in it (see lib/safe-error.ts).

import { NextResponse } from "next/server";

export type ApiErrorCode =
  | "not_authenticated"
  | "forbidden"
  | "invalid_request"
  | "not_found"
  | "conflict"
  | "rate_limited"
  | "unavailable"
  | "server_error";

const DEFAULT_STATUS: Record<ApiErrorCode, number> = {
  not_authenticated: 401,
  forbidden: 403,
  invalid_request: 400,
  not_found: 404,
  conflict: 409,
  rate_limited: 429,
  unavailable: 503,
  server_error: 500,
};

interface ApiErrorOptions {
  /** Overrides the status the code implies. */
  status?: number;
  /** Extra fields the page acts on, e.g. `{ restart: true }`. */
  extra?: Record<string, unknown>;
  headers?: Record<string, string>;
}

export function apiError(code: ApiErrorCode, message: string, options: ApiErrorOptions = {}) {
  return NextResponse.json(
    { error: message, code, ...options.extra },
    { status: options.status ?? DEFAULT_STATUS[code], headers: options.headers },
  );
}

export const notAuthenticated = () => apiError("not_authenticated", "Sign in to continue.");

/** 429 with a Retry-After header, for a caller over its allowance. */
export function rateLimited(retryAfterSeconds: number, message = "You're doing that too often. Wait a few minutes and try again.") {
  return apiError("rate_limited", message, { headers: { "Retry-After": String(Math.max(1, Math.ceil(retryAfterSeconds))) } });
}
