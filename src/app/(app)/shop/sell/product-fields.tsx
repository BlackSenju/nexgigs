"use client";

import { Input, Select } from "@/components/ui/input";
import { SizeEditor } from "@/components/shop/size-editor";
import { DELIVERY_RADIUS_CHOICES } from "@/lib/shop-fulfillment";
import { CheckboxField, ChoiceGroup, FormSection } from "./form-parts";
import { CONDITIONS, SHIPPING_TYPES, type SellForm, type UpdateForm } from "./sell-config";

/** Condition, sizes, stock and how the buyer gets a physical product. */
export function ProductFields({ form, updateForm }: {
  form: SellForm;
  updateForm: UpdateForm;
}) {
  const ships = form.shippingType === "shipping" || form.shippingType === "both";

  return (
    <>
      <FormSection title="Product details">
        <ChoiceGroup
          label="Condition"
          options={CONDITIONS}
          value={form.condition}
          onChange={(value) => updateForm({ condition: value })}
        />
        <CheckboxField checked={form.hasSizes} onChange={(checked) => updateForm({ hasSizes: checked })}>
          This comes in sizes
        </CheckboxField>
        {form.hasSizes ? (
          <SizeEditor rows={form.sizes} onChange={(sizes) => updateForm({ sizes })} tracksStock={!form.madeToOrder} />
        ) : (
          <Input
            label="Quantity available"
            type="number"
            inputMode="numeric"
            value={form.quantityAvailable}
            onChange={(e) => updateForm({ quantityAvailable: e.target.value })}
            placeholder="e.g. 10"
          />
        )}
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
    </>
  );
}
