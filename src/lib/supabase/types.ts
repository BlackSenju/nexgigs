// Short names for the generated database types.
//
// database.types.ts is generated, never edited by hand. Regenerate it after a
// migration with:
//   npx supabase gen types typescript --project-id <staging ref> --schema public > src/lib/supabase/database.types.ts

import type { Database, Json } from "@/lib/supabase/database.types";

export type { Database, Json };

type PublicSchema = Database["public"];

/** A row of a table, as selected with `*`. */
export type Row<T extends keyof PublicSchema["Tables"]> = PublicSchema["Tables"][T]["Row"];
/** What an insert into a table accepts. */
export type Insert<T extends keyof PublicSchema["Tables"]> = PublicSchema["Tables"][T]["Insert"];
/** The arguments of a database function. */
export type RpcArgs<F extends keyof PublicSchema["Functions"]> = PublicSchema["Functions"][F]["Args"];

/**
 * Arguments for a database function, allowing null where the function has a
 * default. Postgres treats an explicit null and a left-out argument the same
 * for these functions; the generated types only describe leaving it out.
 */
export function rpcArgs<F extends keyof PublicSchema["Functions"]>(
  args: { [K in keyof RpcArgs<F>]: RpcArgs<F>[K] | null },
): RpcArgs<F> {
  return args as RpcArgs<F>;
}

/** A value known to be plain JSON (objects, arrays, strings, numbers, booleans, null). */
export function asJson(value: unknown): Json {
  return value as Json;
}
