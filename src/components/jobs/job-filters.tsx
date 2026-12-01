"use client";

import { ChipGroup } from "@/components/ui/chip";
import { SERVICE_CATEGORIES } from "@/lib/constants";

// The same names the post form saves, so every chip can match real gigs.
const OPTIONS = [
  { key: "All", label: "All" },
  ...SERVICE_CATEGORIES.map(({ name }) => ({ key: name as string, label: name as string })),
];

export function JobFilters({
  selected,
  onSelect,
}: {
  selected: string;
  onSelect: (category: string) => void;
}) {
  return <ChipGroup label="Category" options={OPTIONS} active={selected} onSelect={onSelect} />;
}
