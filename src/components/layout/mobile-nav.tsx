"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Search, PlusCircle, MessageSquare, User, ShoppingBag } from "lucide-react";
import { cn } from "@/lib/utils";

const NAV_ITEMS = [
  { href: "/jobs", label: "Gigs", icon: Search },
  { href: "/shop", label: "Shop", icon: ShoppingBag },
  { href: "/jobs/post", label: "Post", icon: PlusCircle },
  { href: "/messages", label: "Inbox", icon: MessageSquare },
  { href: "/profile/me", label: "Account", icon: User },
];

export function MobileNav() {
  const pathname = usePathname();

  function isItemActive(item: typeof NAV_ITEMS[0]) {
    if (item.href === "/jobs") {
      return pathname === "/jobs" || (pathname.startsWith("/jobs/") && !pathname.startsWith("/jobs/post"));
    }
    if (item.href === "/jobs/post") {
      return pathname === "/jobs/post";
    }
    if (item.href === "/shop") {
      return pathname.startsWith("/shop");
    }
    if (item.href === "/profile/me") {
      return pathname.startsWith("/profile") || pathname.startsWith("/settings") || pathname.startsWith("/rewards") || pathname.startsWith("/earnings");
    }
    return pathname.startsWith(item.href);
  }

  return (
    <nav aria-label="App navigation" className="fixed inset-x-0 bottom-0 z-50 border-t border-line bg-background pb-[env(safe-area-inset-bottom)] sm:hidden">
      <div className="grid grid-cols-5 items-center py-1">
        {NAV_ITEMS.map((item) => {
          const active = isItemActive(item);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "mx-1 flex min-h-12 flex-col items-center justify-center gap-1 rounded-lg px-1 py-1 text-xs font-medium transition-colors",
                active ? "bg-card text-brand-accent" : "text-zinc-400 hover:text-zinc-100"
              )}
            >
              <item.icon aria-hidden="true" className="h-5 w-5" />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
