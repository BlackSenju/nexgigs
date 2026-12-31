"use client";

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { saveGigEdit } from "@/lib/actions/gig-edit";
import { LOCKED_NOTE, type GigEdit } from "@/lib/gig-edit";
import { CategoryField, CrewFields, DetailsFields, LocationFields, PayTypeField, PriceFields } from "../../post/fields";
import { locationLabel, PRICING_TYPES, type GigForm } from "../../post/form";
import { applyUpdate, toEdit, toForm } from "./form-values";

const SAVE_FALLBACK = "We couldn't save your changes. Check your connection and try again.";

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="space-y-6">
      <h2 id={id} className="section-title">{title}</h2>
      {children}
    </section>
  );
}

/** Something that can't change once people have applied, shown as text. */
function Fixed({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="field-label">{label}</p>
      <p className="mt-1 text-sm text-fg-muted">{value}</p>
    </div>
  );
}

function Saved({ gigId, told }: { gigId: string; told: number }) {
  // The form is gone, and focus with it: move it here so the result is read out.
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <div ref={ref} tabIndex={-1} className="space-y-4 focus:outline-none">
      <Notice tone="success" title="Changes saved">
        {told > 0 && `We told ${told === 1 ? "the 1 person" : `the ${told} people`} who applied what you changed.`}
      </Notice>
      <ButtonLink href={`/jobs/${gigId}`} size="lg" className="w-full">View gig</ButtonLink>
    </div>
  );
}

export function EditGigForm({ gigId, gig, hasApplicants }: { gigId: string; gig: GigEdit; hasApplicants: boolean }) {
  const [form, setForm] = useState<GigForm>(() => toForm(gig));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [told, setTold] = useState<number | null>(null);

  // Merges into the latest state: picking a city sets the city, then the state.
  const updateForm = (updates: Partial<GigForm>) => setForm((current) => applyUpdate(gig, current, updates));
  const fields = { form, updateForm };

  async function handleSave(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      const result = await saveGigEdit(gigId, toEdit(form));
      if (result.ok) setTold(result.told);
      else setError(result.error);
    } catch (saveError) {
      console.error("[edit-gig] save failed:", saveError);
      setError(SAVE_FALLBACK);
    } finally {
      setSaving(false);
    }
  }

  // Enter picks a state or a city in this form, so only the button saves.
  function keepEnterFromSaving(event: KeyboardEvent) {
    if (event.key === "Enter" && event.target instanceof HTMLInputElement) event.preventDefault();
  }

  if (told !== null) return <Saved gigId={gigId} told={told} />;

  return (
    <form onSubmit={handleSave} onKeyDown={keepEnterFromSaving} noValidate className="space-y-10">
      {hasApplicants && <Notice title="Some things can't change now">{LOCKED_NOTE}</Notice>}

      <Section id="edit-details" title="Details">
        {hasApplicants ? <Fixed label="Category" value={form.category} /> : <CategoryField {...fields} />}
        <DetailsFields {...fields} />
      </Section>

      <Section id="edit-place" title="Location">
        {hasApplicants
          ? <Fixed label="Place" value={form.isRemote ? `${locationLabel(form)} (can be done remotely)` : locationLabel(form)} />
          : <LocationFields {...fields} />}
      </Section>

      <Section id="edit-pay" title="Budget and timing">
        {hasApplicants
          ? <Fixed label="Pricing type" value={PRICING_TYPES.find((p) => p.key === form.pricingType)?.label ?? ""} />
          : <PayTypeField {...fields} />}
        <PriceFields {...fields} />
        <CrewFields {...fields} />
      </Section>

      <div className="space-y-4">
        {error && <Notice tone="danger">{error}</Notice>}
        <Button type="submit" size="lg" className="w-full" disabled={saving}>
          {saving ? "Saving..." : "Save changes"}
        </Button>
      </div>
    </form>
  );
}
