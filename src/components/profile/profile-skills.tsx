"use client";

import { useState } from "react";
import { splitSkills } from "@/lib/profile-view";
import { cn } from "@/lib/utils";

export type ProfileSkill = { id: string; name: string; years: number };

/** One row from `nexgigs_skills` as a chip shows it. */
export function toProfileSkill(row: Record<string, unknown>): ProfileSkill {
  const years = Number(row.experience_years);
  return {
    id: String(row.id),
    name: String(row.skill_name ?? ""),
    years: Number.isFinite(years) && years > 0 ? years : 0,
  };
}

const CHIP = "inline-flex min-h-8 items-center rounded-full border border-line-strong px-3 text-sm text-foreground";

/** The first few skills as chips; the "+2" chip opens the rest and "less" folds them away. */
export function ProfileSkills({ skills }: { skills: readonly ProfileSkill[] }) {
  const [open, setOpen] = useState(false);
  if (skills.length === 0) return null;
  const { shown: first, hidden } = splitSkills(skills);
  const shown = open ? skills : first;
  return (
    <ul aria-label="Skills" className="flex flex-wrap gap-2">
      {shown.map((skill) => (
        <li key={skill.id} className={CHIP}>
          {skill.name}
          {skill.years > 0 && (
            <span className="ml-2 text-xs text-fg-muted">{skill.years} {skill.years === 1 ? "yr" : "yrs"}</span>
          )}
        </li>
      ))}
      {hidden > 0 && (
        <li>
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            aria-label={open ? "Show fewer skills" : `Show ${hidden} more ${hidden === 1 ? "skill" : "skills"}`}
            className={cn(CHIP, "min-h-9 text-fg-muted hover:border-fg-subtle hover:text-foreground")}
          >
            {open ? "less" : `+${hidden}`}
          </button>
        </li>
      )}
    </ul>
  );
}
