"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { activeHref, FOUNDERS_CTA, sidebarGroups, type Viewer } from "@/components/layout/nav-items";
import { ButtonLink } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

const GUEST: Viewer = { signedIn: false, poster: false, admin: false };

export function DesktopSidebar() {
  const pathname = usePathname();
  // Starts as a guest so account links never flash for signed-out visitors.
  const [viewer, setViewer] = useState<Viewer>(GUEST);
  // The guest card says "Sign in", so it waits until the check says signed out:
  // a member shouldn't see it while their session loads.
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    const supabase = createClient();
    let cancelled = false;

    async function load(userId: string | undefined) {
      if (!userId) {
        if (!cancelled) {
          setViewer(GUEST);
          setChecked(true);
        }
        return;
      }
      const { data } = await supabase.from("nexgigs_profiles")
        .select("is_poster, is_admin").eq("id", userId).maybeSingle();
      if (!cancelled) {
        setViewer({ signedIn: true, poster: Boolean(data?.is_poster), admin: Boolean(data?.is_admin) });
        setChecked(true);
      }
    }

    supabase.auth.getUser().then(({ data: { user } }) => load(user?.id));
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      void load(session?.user?.id);
    });
    return () => {
      cancelled = true;
      subscription.unsubscribe();
    };
  }, []);

  const groups = sidebarGroups(viewer);
  const active = activeHref(pathname, groups.flatMap((group) => group.entries));

  return (
    <aside className="fixed bottom-0 left-0 top-16 z-30 hidden w-56 overflow-y-auto border-r border-line bg-background lg:block">
      <nav aria-label="App navigation" className="space-y-6 p-4">
        {groups.map(({ label, entries }) => (
          <div key={label}>
            <p className="eyebrow mb-2 px-3">{label}</p>
            <ul className="space-y-0.5">
              {entries.map(({ href, label: name, icon: Icon }) => {
                const current = active === href;
                return (
                  <li key={href}>
                    <Link
                      href={href}
                      aria-current={current ? "page" : undefined}
                      className={cn(
                        "relative flex min-h-10 items-center gap-3 rounded-control px-3 text-sm font-medium transition-colors",
                        current
                          ? "bg-card text-foreground before:absolute before:inset-y-2 before:left-0 before:w-0.5 before:rounded-full before:bg-accent"
                          : "text-fg-muted hover:bg-card hover:text-foreground",
                      )}
                    >
                      <Icon aria-hidden="true" className="h-4 w-4 shrink-0" />
                      {name}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
      {checked && !viewer.signedIn && (
        <div className="mx-3 mb-4 space-y-2 rounded-card border border-accent/30 bg-accent/5 p-3">
          <p className="text-sm font-bold text-foreground">Opening in Milwaukee</p>
          <p className="text-xs text-fg-muted">Claim one of 100 founding spots before we launch.</p>
          <ButtonLink href={FOUNDERS_CTA.href} size="sm" className="w-full px-2 text-center">{FOUNDERS_CTA.sidebarLabel}</ButtonLink>
          <Link href="/login" className="block text-center text-xs text-fg-muted hover:text-foreground">
            Have an account? Sign in
          </Link>
        </div>
      )}
    </aside>
  );
}
