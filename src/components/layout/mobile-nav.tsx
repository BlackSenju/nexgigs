"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { activeMobileTab, mobileTabs } from "@/components/layout/nav-items";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

/**
 * The tab bar on phones. Its height is `--tabbar-h` in globals.css; keep the
 * two in step if the padding here changes.
 */
export function MobileNav() {
  const pathname = usePathname();
  // Starts as a guest so Inbox and Account never flash for signed-out visitors.
  const [signedIn, setSignedIn] = useState(false);

  useEffect(() => {
    const supabase = createClient();
    supabase.auth.getUser().then(({ data: { user } }) => setSignedIn(Boolean(user)));
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSignedIn(Boolean(session?.user));
    });
    return () => subscription.unsubscribe();
  }, []);

  const tabs = mobileTabs(signedIn);
  const active = activeMobileTab(pathname);

  return (
    <nav aria-label="App navigation" className="fixed inset-x-0 bottom-0 z-50 border-t border-line bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur sm:hidden">
      <div className={cn("grid items-center py-1", tabs.length === 5 ? "grid-cols-5" : "grid-cols-4")}>
        {tabs.map(({ href, label, icon: Icon }) => {
          const current = active === href;
          return (
            <Link
              key={href}
              href={href}
              aria-current={current ? "page" : undefined}
              className={cn(
                "mx-1 flex min-h-12 flex-col items-center justify-center gap-1 rounded-control px-1 text-xs font-medium transition-colors focus-visible:outline-offset-0",
                current ? "text-foreground" : "text-fg-subtle hover:text-foreground",
              )}
            >
              <Icon aria-hidden="true" className={cn("h-5 w-5", current && "text-accent-ink")} />
              <span>{label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
