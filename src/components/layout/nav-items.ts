import {
  Bell, Bookmark, BriefcaseBusiness, Building2, CircleHelp, House, LayoutDashboard,
  MessageSquare, Search, Settings, Shield, ShoppingBag, Store, User, type LucideIcon,
} from "lucide-react";

// One list of destinations for the desktop sidebar and the mobile tab bar.
//
// What is deliberately not here: Rewards, Guilds, Ghost Wall and Learn (still
// reachable by link from Overview and Profile), and the individual business
// tools (talent pool, analytics, invoices, bulk hiring), which sit behind the
// single "Business" entry.

export type NavEntry = { href: string; label: string; icon: LucideIcon };
export type NavGroup = { label: string; entries: NavEntry[] };

const MARKETPLACE: NavEntry[] = [
  { href: "/", label: "Home", icon: House },
  { href: "/shop", label: "Shop", icon: ShoppingBag },
  { href: "/jobs", label: "Gigs", icon: Search },
];

const ACCOUNT: NavEntry[] = [
  { href: "/dashboard", label: "Overview", icon: LayoutDashboard },
  { href: "/saved", label: "Saved", icon: Bookmark },
  { href: "/gigs", label: "My gigs", icon: BriefcaseBusiness },
  { href: "/messages", label: "Inbox", icon: MessageSquare },
  { href: "/notifications", label: "Notifications", icon: Bell },
  { href: "/profile/me", label: "Profile", icon: User },
  { href: "/settings", label: "Settings", icon: Settings },
];

const STOREFRONT: NavEntry = { href: "/dashboard/storefront", label: "My storefront", icon: Store };
const BUSINESS: NavEntry = { href: "/business", label: "Business", icon: Building2 };
const SUPPORT: NavEntry = { href: "/support", label: "Support", icon: CircleHelp };
const HOW_IT_WORKS: NavEntry = { href: "/how-it-works", label: "How it works", icon: CircleHelp };
const ADMIN: NavEntry = { href: "/admin", label: "Admin", icon: Shield };

export type Viewer = { signedIn: boolean; poster: boolean; admin: boolean };

/** The sidebar for this visitor. Guests only see what they can use. */
export function sidebarGroups(viewer: Viewer): NavGroup[] {
  if (!viewer.signedIn) {
    return [
      { label: "Marketplace", entries: MARKETPLACE },
      { label: "NexGigs", entries: [{ href: "/shop/sell", label: "Sell on NexGigs", icon: Store }, HOW_IT_WORKS] },
    ];
  }
  return [
    { label: "Marketplace", entries: MARKETPLACE },
    { label: "Your account", entries: ACCOUNT },
    { label: "Selling", entries: viewer.poster ? [STOREFRONT, BUSINESS] : [STOREFRONT] },
    { label: "Help", entries: viewer.admin ? [SUPPORT, ADMIN] : [SUPPORT] },
  ];
}

/** The five tabs along the bottom on phones. */
export const MOBILE_TABS: NavEntry[] = [
  { href: "/", label: "Home", icon: House },
  { href: "/shop", label: "Shop", icon: ShoppingBag },
  { href: "/jobs", label: "Gigs", icon: Search },
  { href: "/messages", label: "Inbox", icon: MessageSquare },
  { href: "/profile/me", label: "Account", icon: User },
];

/** Pages that belong to the Account tab even though their paths differ. */
const ACCOUNT_AREAS = ["/profile", "/settings", "/rewards", "/earnings", "/dashboard", "/saved", "/notifications", "/gigs", "/business", "/support"];

/** Which of `entries` the current path belongs to: the longest matching href. */
export function activeHref(pathname: string, entries: readonly NavEntry[]): string | null {
  const matches = entries
    .filter(({ href }) => (href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`)))
    .sort((a, b) => b.href.length - a.href.length);
  return matches[0]?.href ?? null;
}

export function activeMobileTab(pathname: string): string | null {
  const direct = activeHref(pathname, MOBILE_TABS.filter((tab) => tab.href !== "/profile/me"));
  if (direct) return direct;
  return ACCOUNT_AREAS.some((area) => pathname === area || pathname.startsWith(`${area}/`)) ? "/profile/me" : null;
}
