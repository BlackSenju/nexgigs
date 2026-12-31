"use client";

import { useState } from "react";
import { bioPreview } from "@/lib/profile-view";
import { cn } from "@/lib/utils";

/** The bio as one short line, with "more" to open the rest. Nothing for an empty bio. */
export function ProfileBio({ bio, className }: { bio: string | null | undefined; className?: string }) {
  const [open, setOpen] = useState(false);
  const whole = (bio ?? "").trim();
  const preview = bioPreview(whole);
  if (!preview.text) return null;

  const expanded = open && preview.cut;
  return (
    <p className={cn("text-sm leading-6 text-fg-muted", expanded && "whitespace-pre-wrap", className)}>
      {expanded ? whole : preview.text}
      {preview.cut && (
        <>
          {" "}
          <button
            type="button"
            aria-expanded={expanded}
            aria-label={expanded ? "Show less of the bio" : "Show more of the bio"}
            onClick={() => setOpen(!open)}
            className="rounded px-1 py-1.5 font-semibold text-accent-ink hover:text-accent-ink-hover"
          >
            {expanded ? "less" : "more"}
          </button>
        </>
      )}
    </p>
  );
}
