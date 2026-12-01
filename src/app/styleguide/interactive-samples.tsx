"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ChipGroup } from "@/components/ui/chip";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Price } from "@/components/ui/price";
import { StickyActionBar } from "@/components/ui/sticky-action-bar";

const CATEGORIES = [
  { key: "", label: "All" },
  { key: "product", label: "Products" },
  { key: "service", label: "Services" },
  { key: "digital", label: "Digital" },
  { key: "experience", label: "Experiences" },
] as const;

type CategoryKey = (typeof CATEGORIES)[number]["key"];

export function InteractiveSamples() {
  const [category, setCategory] = useState<CategoryKey>("");
  const [confirming, setConfirming] = useState(false);

  return (
    <div className="space-y-8">
      <ChipGroup label="Listing type" options={CATEGORIES} active={category} onSelect={setCategory} />

      <div>
        <Button variant="outline" onClick={() => setConfirming(true)}>Open a confirm dialog</Button>
        <ConfirmDialog
          open={confirming}
          title="Delete this listing?"
          description="It comes out of the shop straight away. Orders already placed are not affected."
          confirmLabel="Delete listing"
          confirmVariant="danger"
          onConfirm={() => setConfirming(false)}
          onCancel={() => setConfirming(false)}
        />
      </div>

      <div className="max-w-md">
        <p className="mb-3 text-sm text-fg-muted">
          On phones this bar is fixed to the bottom of the screen; here it is shown in place.
        </p>
        <StickyActionBar
          className="static rounded-card border"
          summary={<><p className="text-xs text-fg-muted">Total with delivery</p><Price amount={29.5} size="lg" /></>}
        >
          <Button size="lg">Buy now</Button>
        </StickyActionBar>
      </div>
    </div>
  );
}
