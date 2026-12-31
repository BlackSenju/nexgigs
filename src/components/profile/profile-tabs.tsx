"use client";

import { type KeyboardEvent } from "react";
import { PROFILE_TABS, PROFILE_TAB_LABELS, type ProfileTab } from "@/lib/profile-view";
import { cn } from "@/lib/utils";

const tabId = (prefix: string, tab: ProfileTab) => `${prefix}-tab-${tab}`;
const panelId = (prefix: string, tab: ProfileTab) => `${prefix}-panel-${tab}`;

/** Spread onto the element that holds a tab's content. Focusable, so the keyboard reaches a panel with no links in it. */
export function profileTabPanel(prefix: string, tab: ProfileTab) {
  return { role: "tabpanel", id: panelId(prefix, tab), "aria-labelledby": tabId(prefix, tab), tabIndex: 0 } as const;
}

interface ProfileTabsProps {
  /** Unique on the page; ties each tab to its panel. */
  idPrefix: string;
  active: ProfileTab;
  onSelect: (tab: ProfileTab) => void;
  className?: string;
}

/** Work, Shop and Reviews as underlined tabs. Arrow keys move between them. */
export function ProfileTabs({ idPrefix, active, onSelect, className }: ProfileTabsProps) {
  function handleKey(event: KeyboardEvent<HTMLDivElement>) {
    const current = PROFILE_TABS.indexOf(active);
    const last = PROFILE_TABS.length - 1;
    const target: Record<string, number> = {
      ArrowRight: current === last ? 0 : current + 1,
      ArrowLeft: current === 0 ? last : current - 1,
      Home: 0,
      End: last,
    };
    const next = target[event.key];
    if (next === undefined) return;
    event.preventDefault();
    const tab = PROFILE_TABS[next];
    onSelect(tab);
    document.getElementById(tabId(idPrefix, tab))?.focus();
  }

  return (
    <div
      role="tablist"
      aria-label="Profile sections"
      onKeyDown={handleKey}
      className={cn("flex border-b border-line", className)}
    >
      {PROFILE_TABS.map((tab) => {
        const selected = tab === active;
        return (
          <button
            key={tab}
            type="button"
            role="tab"
            id={tabId(idPrefix, tab)}
            aria-selected={selected}
            // Only the open tab has a panel on the page to point at.
            aria-controls={selected ? panelId(idPrefix, tab) : undefined}
            tabIndex={selected ? 0 : -1}
            onClick={() => onSelect(tab)}
            className={cn(
              "-mb-px min-h-11 flex-1 border-b-2 px-2 text-sm transition-colors focus-visible:outline-offset-[-2px]",
              selected
                ? "border-accent font-semibold text-foreground"
                : "border-transparent font-medium text-fg-muted hover:text-foreground",
            )}
          >
            {PROFILE_TAB_LABELS[tab]}
          </button>
        );
      })}
    </div>
  );
}
