"use client";

import { Input, Select } from "@/components/ui/input";
import { DELIVERY_RADIUS_CHOICES } from "@/lib/shop-fulfillment";
import { CheckboxField, ChoiceButton, ChoiceFieldset, ChoiceGroup, FormSection, ProNote } from "./form-parts";
import { CONDITIONS, SHIPPING_TYPES, SIZE_CHOICES, splitList, type SellForm, type UpdateForm } from "./sell-config";

/** Condition, stock, how the buyer gets it, and variants for a physical product. */
export function ProductFields({ form, updateForm, isPro }: {
  form: SellForm;
  updateForm: UpdateForm;
  isPro: boolean;
}) {
  const ships = form.shippingType === "shipping" || form.shippingType === "both";
  const sizes = splitList(form.sizes);

  return (
    <>
      <FormSection title="Product details">
        <ChoiceGroup
          label="Condition"
          options={CONDITIONS}
          value={form.condition}
          onChange={(value) => updateForm({ condition: value })}
        />
        <Input
          label="Quantity available"
          type="number"
          inputMode="numeric"
          value={form.quantityAvailable}
          onChange={(e) => updateForm({ quantityAvailable: e.target.value })}
          placeholder="e.g. 10"
        />
        <CheckboxField checked={form.madeToOrder} onChange={(checked) => updateForm({ madeToOrder: checked })}>
          Made to order
        </CheckboxField>
      </FormSection>

      <FormSection title="Pickup, delivery and shipping">
        <ChoiceGroup
          label="How will the buyer get this?"
          options={SHIPPING_TYPES}
          value={form.shippingType}
          onChange={(value) => updateForm({ shippingType: value })}
        />
        {ships && (
          <Input
            label="Shipping cost ($)"
            inputMode="decimal"
            value={form.shippingPrice}
            onChange={(e) => updateForm({ shippingPrice: e.target.value })}
            placeholder="5.00"
          />
        )}
        <CheckboxField checked={form.localDelivery} onChange={(checked) => updateForm({ localDelivery: checked })}>
          I also deliver locally myself, within a set distance of my city
        </CheckboxField>
        {form.localDelivery && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Select
              label="Delivers within"
              value={form.deliveryRadius}
              onChange={(e) => updateForm({ deliveryRadius: e.target.value })}
            >
              {DELIVERY_RADIUS_CHOICES.map((miles) => <option key={miles} value={miles}>{miles} miles</option>)}
            </Select>
            <Input
              label="Delivery fee ($)"
              inputMode="decimal"
              value={form.deliveryFee}
              onChange={(e) => updateForm({ deliveryFee: e.target.value })}
              placeholder="5.00"
            />
          </div>
        )}
        {form.shippingType !== "shipping" && (
          <p className="text-xs leading-5 text-fg-subtle">
            Buyers see only your city. You&apos;ll add a private pickup spot after publishing, and buyers see it only once they&apos;ve paid.
          </p>
        )}
      </FormSection>

      <FormSection title="Sizes, colors and options" optional>
        <div className="space-y-2">
          <ChoiceFieldset label="Available sizes">
            {SIZE_CHOICES.map((size) => {
              const selected = sizes.includes(size);
              // The free plan offers one size.
              const atFreeLimit = !isPro && sizes.length >= 1 && !selected;
              return (
                <ChoiceButton
                  key={size}
                  selected={selected}
                  disabled={atFreeLimit}
                  onClick={() => {
                    const updated = selected ? sizes.filter((s) => s !== size) : [...sizes, size];
                    updateForm({ sizes: updated.join(",") });
                  }}
                >
                  {size}
                </ChoiceButton>
              );
            })}
          </ChoiceFieldset>
          {!isPro && <ProNote>can offer all sizes</ProNote>}
        </div>

        <div className="space-y-2">
          <Input
            label="Available colors"
            value={form.colors}
            onChange={(e) => {
              // The free plan offers one color, so commas are dropped.
              const value = isPro ? e.target.value : e.target.value.replace(/,/g, "");
              updateForm({ colors: value });
            }}
            placeholder={isPro ? "e.g. Black, White, Red, Navy" : "e.g. Black"}
          />
          {!isPro && <ProNote>can offer all colors</ProNote>}
        </div>

        <Input
          label="Other options"
          value={form.customOptions}
          onChange={(e) => updateForm({ customOptions: e.target.value })}
          placeholder="e.g. Gold, Silver, Rose Gold or 14in, 16in, 18in chain"
        />
      </FormSection>
    </>
  );
}
