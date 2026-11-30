"use client";

import { MapPin, Package, Truck } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatCents } from "@/lib/shop-order-status";
import { METHOD_LABELS, US_STATES, type OfferedMethod } from "@/lib/shop-fulfillment";
import type { PhysicalMethod } from "@/lib/shop-quote";

export interface AddressDraft {
  recipientName: string;
  line1: string;
  line2: string;
  city: string;
  state: string;
  postalCode: string;
}

export const EMPTY_ADDRESS: AddressDraft = { recipientName: "", line1: "", line2: "", city: "", state: "WI", postalCode: "" };

export interface ProductChoice {
  method: PhysicalMethod | null;
  quantity: number;
  address: AddressDraft;
}

const ICONS: Record<PhysicalMethod, React.ElementType> = { pickup: MapPin, local_delivery: Truck, shipping: Package };

function methodNote(offer: OfferedMethod, sellerCity: string | null) {
  switch (offer.method) {
    case "pickup":
      return `${sellerCity ? `In ${sellerCity}. ` : ""}The exact spot is shown after you pay.`;
    case "local_delivery":
      return `Within ${offer.radiusMiles} miles of ${sellerCity ?? "the seller"}. ${offer.feeCents ? formatCents(offer.feeCents) : "Free"}.`;
    case "shipping":
      return `US addresses. ${offer.feeCents ? `${formatCents(offer.feeCents)} flat rate` : "Free shipping"}.`;
  }
}

const inputClass = "w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:border-brand-orange focus:outline-none";

/** How the buyer gets a product, how many, and where it goes. */
export function FulfillmentPicker({ offers, maxQuantity, sellerCity, choice, onChange }: {
  offers: OfferedMethod[];
  maxQuantity: number;
  sellerCity: string | null;
  choice: ProductChoice;
  onChange: (next: ProductChoice) => void;
}) {
  const needsAddress = choice.method === "local_delivery" || choice.method === "shipping";
  const setAddress = (patch: Partial<AddressDraft>) => onChange({ ...choice, address: { ...choice.address, ...patch } });

  return (
    <div className="mt-6 space-y-4">
      <fieldset>
        <legend className="mb-2 text-sm font-semibold text-white">How do you want to get it?</legend>
        <div className="space-y-2">
          {offers.map((offer) => {
            const Icon = ICONS[offer.method];
            const selected = choice.method === offer.method;
            return (
              <label
                key={offer.method}
                className={cn(
                  "flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors",
                  selected ? "border-brand-orange bg-brand-orange/10" : "border-zinc-700 hover:border-zinc-500",
                )}
              >
                <input
                  type="radio"
                  name="fulfillment-method"
                  value={offer.method}
                  checked={selected}
                  onChange={() => onChange({ ...choice, method: offer.method })}
                  className="mt-1 accent-brand-orange"
                />
                <Icon aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400" />
                <span>
                  <span className="block text-sm font-medium text-white">{METHOD_LABELS[offer.method]}</span>
                  <span className="block text-xs text-zinc-400">{methodNote(offer, sellerCity)}</span>
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      {maxQuantity > 1 && (
        <label className="flex items-center justify-between gap-3 text-sm text-white">
          Quantity
          <select
            value={choice.quantity}
            onChange={(e) => onChange({ ...choice, quantity: Number(e.target.value) })}
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-sm"
          >
            {Array.from({ length: maxQuantity }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
      )}

      {needsAddress && (
        <fieldset className="space-y-2">
          <legend className="mb-1 text-sm font-semibold text-white">
            {choice.method === "shipping" ? "Ship to" : "Deliver to"}
          </legend>
          <p className="text-xs text-zinc-400">This address is shared with the seller once you&apos;ve paid, so they can deliver or ship it.</p>
          <input aria-label="Full name" autoComplete="name" placeholder="Full name" maxLength={100}
            value={choice.address.recipientName} onChange={(e) => setAddress({ recipientName: e.target.value })} className={inputClass} />
          <input aria-label="Street address" autoComplete="address-line1" placeholder="Street address" maxLength={200}
            value={choice.address.line1} onChange={(e) => setAddress({ line1: e.target.value })} className={inputClass} />
          <input aria-label="Apartment, suite (optional)" autoComplete="address-line2" placeholder="Apartment, suite (optional)" maxLength={200}
            value={choice.address.line2} onChange={(e) => setAddress({ line2: e.target.value })} className={inputClass} />
          <div className="grid grid-cols-[1fr_5rem_6.5rem] gap-2">
            <input aria-label="City" autoComplete="address-level2" placeholder="City" maxLength={100}
              value={choice.address.city} onChange={(e) => setAddress({ city: e.target.value })} className={inputClass} />
            <select aria-label="State" autoComplete="address-level1" value={choice.address.state}
              onChange={(e) => setAddress({ state: e.target.value })} className={inputClass}>
              {US_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <input aria-label="ZIP code" autoComplete="postal-code" inputMode="numeric" placeholder="ZIP" maxLength={10}
              value={choice.address.postalCode} onChange={(e) => setAddress({ postalCode: e.target.value })} className={inputClass} />
          </div>
        </fieldset>
      )}
    </div>
  );
}
