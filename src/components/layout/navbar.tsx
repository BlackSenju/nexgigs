"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { Avatar } from "@/components/ui/avatar";
import { LogOut, Bell } from "lucide-react";
import { getUnreadCount } from "@/lib/actions/notifications";
import type { User as SupabaseUser } from "@supabase/supabase-js";
import { BrandLink } from "@/components/layout/brand-link";

export function Navbar() {
  const [user, setUser] = useState<SupabaseUser | null>(null);
  const [profile, setProfile] = useState<{ avatar_url?: string; first_name?: string; last_initial?: string } | null>(null);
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
        // Fetch unread notification count
        getUnreadCount().then(setUnreadCount).catch(() => {});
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
    <header className="fixed inset-x-0 top-0 z-50 border-b border-line bg-background">
      <div className="mx-auto flex h-16 max-w-screen-2xl items-center justify-between gap-4 px-4 sm:px-6">
          <BrandLink href={user ? "/dashboard" : "/"} />

          <nav aria-label="Marketplace" className="hidden items-center gap-6 text-sm font-medium text-zinc-300 sm:flex lg:hidden">
            <Link href="/jobs" className="rounded hover:text-white">Browse gigs</Link>
            <Link href="/shop" className="rounded hover:text-white">Shop</Link>
            <Link href="/saved" className="rounded hover:text-white">Saved</Link>
          </nav>

          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            {user ? (
              <>
                <Link href="/jobs/post" className="hidden rounded-lg border border-line px-3 py-2 text-sm font-semibold hover:bg-card sm:inline-flex">
                  Post a gig
                </Link>
                <Link href="/notifications" aria-label={unreadCount ? `Notifications, ${unreadCount} unread` : "Notifications"} className="relative grid h-10 w-10 place-items-center rounded-lg text-zinc-300 hover:bg-card hover:text-white">
                  <Bell aria-hidden="true" className="h-[18px] w-[18px]" />
                  {unreadCount > 0 && (
                    <span className="absolute -top-0.5 -right-0.5 flex items-center justify-center min-w-[18px] h-[18px] rounded-full bg-red-500 text-white text-[10px] font-bold px-1">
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
                <button type="button" onClick={handleLogout} aria-label="Sign out" title="Sign out" className="grid h-10 w-10 place-items-center rounded-lg text-zinc-400 hover:bg-card hover:text-white">
                  <LogOut aria-hidden="true" className="h-4 w-4" />
                </button>
              </>
            ) : (
              <>
                <Link href="/login" className="rounded px-2 py-2 text-sm font-semibold hover:text-brand-accent">Sign in</Link>
                <Link href="/signup" className="rounded-lg bg-brand-orange px-3 py-2 text-sm font-semibold text-brand-black hover:bg-brand-accent">Join NexGigs</Link>
              </>
            )}
          </div>
      </div>
    </header>
  );
}
