"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Bell, LogOut, Plus } from "lucide-react";
import type { User as SupabaseUser } from "@supabase/supabase-js";
import { BrandLink } from "@/components/layout/brand-link";
import { FOUNDERS_CTA } from "@/components/layout/nav-items";
import { Avatar } from "@/components/ui/avatar";
import { ButtonLink } from "@/components/ui/button";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { getUnreadCount } from "@/lib/actions/notifications";
import { createClient } from "@/lib/supabase/client";

const ICON_BUTTON = "relative grid h-10 w-10 place-items-center rounded-control text-fg-muted transition-colors hover:bg-card hover:text-foreground";

export function Navbar() {
  const [user, setUser] = useState<SupabaseUser | null>(null);
  const [profile, setProfile] = useState<{ avatar_url: string | null; first_name: string; last_initial: string } | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    const supabase = createClient();
    supabase.auth.getUser().then(({ data }) => {
      setUser(data.user);
      if (data.user) {
        supabase
          .from("nexgigs_profiles")
          .select("avatar_url, first_name, last_initial")
          .eq("id", data.user.id)
          .single()
          .then(({ data: p }) => setProfile(p));
        // The bell still works without a count, so a failed count is not shown.
        getUnreadCount().then(setUnreadCount).catch(() => setUnreadCount(0));
      }
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
    });

    return () => subscription.unsubscribe();
  }, []);

  async function handleLogout() {
    const supabase = createClient();
    await supabase.auth.signOut();
    window.location.href = "/";
  }

  return (
    <header className="fixed inset-x-0 top-0 z-50 border-b border-line bg-background/95 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-screen-2xl items-center justify-between gap-4 px-4 sm:px-6">
        <BrandLink />

        <nav aria-label="Marketplace" className="hidden items-center gap-6 text-sm font-medium text-fg-muted sm:flex lg:hidden">
          <Link href="/shop" className="rounded hover:text-foreground">Shop</Link>
          <Link href="/jobs" className="rounded hover:text-foreground">Gigs</Link>
          <Link href={user ? "/saved" : "/how-it-works"} className="rounded hover:text-foreground">
            {user ? "Saved" : "How it works"}
          </Link>
        </nav>

        <div className="flex shrink-0 items-center gap-1 sm:gap-2">
          <ThemeToggle />
          {user ? (
            <>
              <ButtonLink href="/jobs/post" variant="outline" size="sm" className="mr-1 px-2.5 sm:px-3" aria-label="Post a gig">
                <Plus aria-hidden="true" className="h-4 w-4" />
                <span className="hidden sm:inline">Post a gig</span>
              </ButtonLink>
              <Link href="/notifications" aria-label={unreadCount ? `Notifications, ${unreadCount} unread` : "Notifications"} className={ICON_BUTTON}>
                <Bell aria-hidden="true" className="h-[18px] w-[18px]" />
                {unreadCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1 text-xs font-bold leading-none text-accent-fg">
                    {unreadCount > 99 ? "99+" : unreadCount}
                  </span>
                )}
              </Link>
              <Link href="/profile/me" aria-label="My profile" className="rounded-full">
                <Avatar
                  src={profile?.avatar_url}
                  firstName={profile?.first_name}
                  lastInitial={profile?.last_initial}
                  size="sm"
                />
              </Link>
              <button type="button" onClick={handleLogout} aria-label="Sign out" title="Sign out" className={ICON_BUTTON}>
                <LogOut aria-hidden="true" className="h-4 w-4" />
              </button>
            </>
          ) : (
            <>
              <Link href="/login" className="rounded px-3 py-2 text-sm font-semibold text-foreground hover:text-fg-muted">Sign in</Link>
              <ButtonLink href={FOUNDERS_CTA.href} size="sm">{FOUNDERS_CTA.topBarLabel}</ButtonLink>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
