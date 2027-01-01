import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import type { Database } from "@/lib/supabase/database.types";
import { getAuthAssurance } from "@/lib/auth-assurance";

export function createClient() {
  const cookieStore = cookies();

  const client = createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            );
          } catch {
            // The `setAll` method was called from a Server Component.
            // This can be ignored if you have middleware refreshing sessions.
          }
        },
      },
    }
  );

  // Every authenticated server page, action and API obtains its identity
  // through this method. Keep an enrolled AAL1 session unauthenticated until
  // its challenge reaches AAL2, including when a Server Action is posted
  // through an otherwise public or authentication page.
  const getUser = client.auth.getUser.bind(client.auth);
  client.auth.getUser = (async (...args: Parameters<typeof getUser>) => {
    const result = await getUser(...args);
    if (!result.data.user) return result;
    if (await getAuthAssurance(client) === "satisfied") return result;

    return { data: { user: null }, error: null } as unknown as Awaited<ReturnType<typeof getUser>>;
  }) as typeof client.auth.getUser;

  return client;
}
