"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { MOBILE_TABS, activeMobileTab } from "@/components/layout/nav-items";
import { cn } from "@/lib/utils";

/**
 * The tab bar on phones. Its height is `--tabbar-h` in globals.css; keep the
 * two in step if the padding here changes.
 */
export function MobileNav() {
  const pathname = usePathname();
  const active = activeMobileTab(pathname);

  return (
    <nav aria-label="App navigation" className="fixed inset-x-0 bottom-0 z-50 border-t border-line bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur sm:hidden">
      <div className="grid grid-cols-5 items-center py-1">
        {MOBILE_TABS.map(({ href, label, icon: Icon }) => {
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
              <Icon aria-hidden="true" className={cn("h-5 w-5", current && "text-accent")} />
              <span>{label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
