"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { CurrencyInput } from "@/components/ui/currency-input";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { updatePlanPrices } from "@/lib/actions/plan-prices";
import { MAX_PLAN_PRICE, MIN_PLAN_PRICE, planPricesSchema, type PlanInterval, type PlanPricesInput } from "@/lib/plan-prices";
import { ChoiceGroup } from "../../sell/form-parts";
import { BILLING_INTERVALS } from "../../sell/sell-config";

const PERIOD: Record<PlanInterval, string> = { weekly: "week", biweekly: "2 weeks", monthly: "month" };
const dollars = (value: string) => (value.trim() === "" ? NaN : Number(value));

export function PricingForm({ itemId, initial, hasPackages }: {
  itemId: string;
  initial: PlanPricesInput;
  hasPackages: boolean;
}) {
  const router = useRouter();
  const [title, setTitle] = useState(initial.title);
  const [interval, setBillingInterval] = useState<PlanInterval>(initial.interval);
  const [price, setPrice] = useState(String(initial.price));
  const [weeklyPrice, setWeeklyPrice] = useState(initial.weeklyPrice === null ? "" : String(initial.weeklyPrice));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const takesWeekly = interval === "monthly" && !hasPackages;

  async function save() {
    setError(null);
    const parsed = planPricesSchema.safeParse({
      title,
      price: dollars(price),
      interval,
      weeklyPrice: takesWeekly && weeklyPrice.trim() !== "" ? dollars(weeklyPrice) : null,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Check these prices");
      return;
    }
    setSaving(true);
    try {
      const result = await updatePlanPrices(itemId, parsed.data);
      if (result.ok) {
        router.push(`/shop/${itemId}`);
        return;
      }
      setError(result.error);
    } catch {
      setError("We couldn't save that. Check your connection and try again.");
    }
    setSaving(false);
  }

  return (
    <form className="space-y-6" onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <Input label="Title" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={200} />
      <ChoiceGroup
        label="Billing frequency"
        layout="columns"
        options={BILLING_INTERVALS}
        value={interval}
        onChange={(value) => setBillingInterval(value as PlanInterval)}
      />
      <CurrencyInput label={`Price per ${PERIOD[interval]}`} value={price} onChange={setPrice} min={MIN_PLAN_PRICE} max={MAX_PLAN_PRICE} />
      {takesWeekly && (
        <div className="space-y-2">
          <CurrencyInput
            label="Price per week (optional)"
            value={weeklyPrice}
            onChange={setWeeklyPrice}
            min={MIN_PLAN_PRICE}
            max={MAX_PLAN_PRICE}
          />
          <p className="text-xs leading-5 text-fg-subtle">
            Add one and customers choose to pay weekly or monthly. Leave it empty to offer monthly only.
          </p>
        </div>
      )}
      <Notice>NexGigs doesn&apos;t charge plans yet. Customers message you with the billing they picked.</Notice>
      {error && <Notice tone="danger">{error}</Notice>}
      <Button type="submit" size="lg" className="w-full" loading={saving} disabled={saving}>Save</Button>
    </form>
  );
}
