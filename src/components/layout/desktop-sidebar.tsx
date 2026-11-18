"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Award, BarChart3, Bell, Bookmark, BriefcaseBusiness, Building2, CircleHelp,
  FileText, House, MessageSquare, Search, Settings, Shield, ShoppingBag, Store, User,
  Users, type LucideIcon,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

type NavEntry = { href: string; label: string; icon: LucideIcon };

const marketplace: NavEntry[] = [
  { href: "/dashboard", label: "Overview", icon: House },
  { href: "/jobs", label: "Browse gigs", icon: Search },
  { href: "/shop", label: "Shop", icon: ShoppingBag },
  { href: "/saved", label: "Saved", icon: Bookmark },
];

const account: NavEntry[] = [
  { href: "/gigs", label: "My gigs", icon: BriefcaseBusiness },
  { href: "/messages", label: "Inbox", icon: MessageSquare },
  { href: "/notifications", label: "Notifications", icon: Bell },
  { href: "/profile/me", label: "My profile", icon: User },
  { href: "/rewards", label: "Rewards", icon: Award },
  { href: "/settings", label: "Settings", icon: Settings },
  { href: "/support", label: "Support", icon: CircleHelp },
];

const business: NavEntry[] = [
  { href: "/dashboard/storefront", label: "My storefront", icon: Store },
  { href: "/business", label: "Business overview", icon: Building2 },
  { href: "/business/talent-pool", label: "Talent pool", icon: Users },
  { href: "/business/analytics", label: "Analytics", icon: BarChart3 },
  { href: "/business/invoices", label: "Invoices", icon: FileText },
];

export function DesktopSidebar() {
  const pathname = usePathname();
  const [roles, setRoles] = useState({ poster: false, admin: false });

  useEffect(() => {
    const supabase = createClient();
    supabase.auth.getUser().then(async ({ data: { user } }) => {
      if (!user) return;
      const { data } = await supabase.from("nexgigs_profiles")
        .select("is_poster, is_admin").eq("id", user.id).maybeSingle();
      setRoles({ poster: Boolean(data?.is_poster), admin: Boolean(data?.is_admin) });
    });
  }, []);

  const groups = [
    { label: "Marketplace", entries: marketplace },
    { label: "Your account", entries: account },
    { label: "Business", entries: roles.poster ? business : business.slice(0, 1) },
    ...(roles.admin ? [{ label: "Administration", entries: [{ href: "/admin", label: "Admin", icon: Shield }] }] : []),
  ];
  const active = groups.flatMap((group) => group.entries)
    .filter(({ href }) => pathname === href || pathname.startsWith(`${href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;

  return (
    <aside className="fixed bottom-0 left-0 top-16 z-30 hidden w-56 overflow-y-auto border-r border-line bg-background lg:block">
      <nav aria-label="App navigation" className="space-y-5 p-4">
        {groups.map(({ label, entries }) => (
          <div key={label}>
            <p className="mb-1.5 px-3 text-xs font-semibold text-zinc-400">{label}</p>
            <ul className="space-y-0.5">
              {entries.map(({ href, label: name, icon: Icon }) => (
                <li key={href}>
                  <Link
                    href={href}
                    aria-current={active === href ? "page" : undefined}
                    className={cn(
                      "flex min-h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors",
                      active === href ? "bg-card text-brand-accent" : "text-zinc-300 hover:bg-card hover:text-white",
                    )}
                  >
                    <Icon aria-hidden="true" className="h-4 w-4 shrink-0" />
                    {name}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
    </aside>
  );
}
