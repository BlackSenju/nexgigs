"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { dollarsToCents } from "@/lib/shop-quote";
import { DELIVERY_RADIUS_CHOICES, US_STATES, type FulfillmentSettings, type PickupSpot } from "@/lib/shop-fulfillment";
import { savePickupSpot, updateListingFulfillment, updateListingSizes } from "@/lib/actions/shop-fulfillment";
import { SizeEditor } from "@/components/shop/size-editor";
import { toSizeOptions, toSizeRows, type SizeOption } from "@/lib/shop-sizes";

const inputClass = "w-full rounded-lg border border-line-strong bg-zinc-900 px-3 py-2 text-sm text-foreground placeholder:text-zinc-500 focus:border-brand-orange focus:outline-none";
const centsToDollars = (cents: number) => (cents / 100).toFixed(2);

function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-3">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-1 accent-brand-orange" />
      <span>
        <span className="block text-sm font-medium text-foreground">{label}</span>
        <span className="block text-xs text-zinc-400">{hint}</span>
      </span>
    </label>
  );
}

export function FulfillmentForm({ itemId, initial, initialSizes, spot, sellerCity }: {
  itemId: string;
  initial: FulfillmentSettings;
  /** Null: the listing has no sizes. */
  initialSizes: SizeOption[] | null;
  spot: PickupSpot | null;
  sellerCity: string | null;
}) {
  const router = useRouter();
  const [settings, setSettings] = useState(initial);
  const [deliveryFee, setDeliveryFee] = useState(centsToDollars(initial.deliveryFeeCents));
  const [shippingFee, setShippingFee] = useState(centsToDollars(initial.shippingFeeCents));
  const [stock, setStock] = useState(initial.stockQuantity === null ? "" : String(initial.stockQuantity));
  // The stock this form last loaded or saved. Kept apart from the refreshed
  // prop: checkouts change stock meanwhile, and only a stock the seller
  // actually edited may be written, checked against what they saw.
  const [stockBaseline, setStockBaseline] = useState(initial.stockQuantity);
  const [hasSizes, setHasSizes] = useState(initialSizes !== null);
  const [sizeRows, setSizeRows] = useState(toSizeRows(initialSizes ?? []));
  const [sizesTracked, setSizesTracked] = useState(
    initialSizes ? initialSizes.every((size) => size.stock !== null) : initial.stockQuantity !== null);
  // The sizes as last loaded or saved: a save only lands if they still are.
  const [sizesBaseline, setSizesBaseline] = useState(initialSizes);
  const [address, setAddress] = useState<PickupSpot>(spot ?? { line1: "", line2: "", city: "", state: "WI", postalCode: "", instructions: "" });
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: "error" | "ok"; text: string } | null>(null);

  const set = (patch: Partial<FulfillmentSettings>) => setSettings((s) => ({ ...s, ...patch }));
  const setSpot = (patch: Partial<PickupSpot>) => setAddress((a) => ({ ...a, ...patch }));
  const tracksStock = settings.stockQuantity !== null;

  async function save() {
    setMessage(null);
    const deliveryFeeCents = settings.localDeliveryEnabled ? dollarsToCents(deliveryFee || "0") : 0;
    const shippingFeeCents = settings.shippingEnabled ? dollarsToCents(shippingFee || "0") : 0;
    if (deliveryFeeCents === null || shippingFeeCents === null) {
      setMessage({ tone: "error", text: "Enter fees in dollars, like 5 or 4.99." });
      return;
    }
    const stockQuantity = tracksStock ? Number(stock) : null;
    if (!hasSizes && tracksStock && (!/^\d+$/.test(stock.trim()))) {
      setMessage({ tone: "error", text: "Enter how many you have, as a whole number." });
      return;
    }
    if (hasSizes && sizesTracked && sizeRows.some((row) => row.stock.trim() === "")) {
      setMessage({ tone: "error", text: "Enter how many you have of each size, or turn off tracking." });
      return;
    }
    const sizes = hasSizes ? toSizeOptions(sizeRows, !sizesTracked) : null;
    if (sizes && !sizes.ok) {
      setMessage({ tone: "error", text: sizes.error });
      return;
    }
    const newSizes = sizes?.ok ? sizes.sizes : null;
    const sizesChanged = JSON.stringify(newSizes) !== JSON.stringify(sizesBaseline);
    // While sizes are involved, the listing's stock is their total: leave it alone here.
    const sizedListing = hasSizes || sizesBaseline !== null;

    setSaving(true);
    try {
      // The pickup spot first: pickup can't be bought without one.
      if (settings.pickupEnabled) {
        const spotResult = await savePickupSpot(address);
        if (!spotResult.ok) {
          setMessage({ tone: "error", text: `Pickup spot: ${spotResult.error}` });
          return;
        }
      }
      // Sizes first: a refused size change (a sale or a checkout meanwhile)
      // then saves nothing, rather than half of the form.
      if (sizesChanged) {
        const sizesResult = await updateListingSizes(itemId, sizesBaseline, newSizes);
        if (!sizesResult.ok) {
          setMessage({ tone: "error", text: `Sizes: ${sizesResult.error}` });
          return;
        }
        setSizesBaseline(newSizes);
        // Without sizes, the listing keeps their total as its own stock.
        if (!newSizes && sizesBaseline) {
          const total = sizesBaseline.every((size) => size.stock !== null)
            ? sizesBaseline.reduce((sum, size) => sum + (size.stock ?? 0), 0) : null;
          setStockBaseline(total);
          setStock(total === null ? "" : String(total));
          set({ stockQuantity: total });
        }
      }
      const result = await updateListingFulfillment(itemId, {
        ...settings, deliveryFeeCents, shippingFeeCents, stockQuantity: sizedListing ? stockBaseline : stockQuantity,
      }, stockBaseline);
      if (!result.ok) {
        setMessage({ tone: "error", text: sizesChanged ? `Sizes saved. ${result.error}` : result.error });
        return;
      }
      if (!sizedListing) setStockBaseline(stockQuantity);
      setMessage({ tone: "ok", text: "Saved." });
      router.refresh();
    } catch {
      setMessage({ tone: "error", text: "Could not save. Check your connection and try again." });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="space-y-6" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <section className="space-y-4 rounded-xl border border-line bg-card p-4">
        <h2 className="text-sm font-semibold">How buyers can get it</h2>

        <Toggle checked={settings.pickupEnabled} onChange={(v) => set({ pickupEnabled: v })}
          label="Pickup" hint="Buyers collect it from your pickup spot. They only see the address after paying." />
        {settings.pickupEnabled && (
          <fieldset className="space-y-2 pl-7">
            <legend className="mb-1 text-xs font-medium text-zinc-300">Your pickup spot (private, used for all your pickup listings)</legend>
            <input aria-label="Street address" placeholder="Street address" maxLength={200} value={address.line1}
              onChange={(e) => setSpot({ line1: e.target.value })} className={inputClass} />
            <input aria-label="Unit (optional)" placeholder="Unit (optional)" maxLength={200} value={address.line2 ?? ""}
              onChange={(e) => setSpot({ line2: e.target.value })} className={inputClass} />
            <div className="grid grid-cols-[1fr_5rem_6.5rem] gap-2">
              <input aria-label="City" placeholder="City" maxLength={100} value={address.city}
                onChange={(e) => setSpot({ city: e.target.value })} className={inputClass} />
              <select aria-label="State" value={address.state} onChange={(e) => setSpot({ state: e.target.value as PickupSpot["state"] })} className={inputClass}>
                {US_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              <input aria-label="ZIP code" placeholder="ZIP" inputMode="numeric" maxLength={10} value={address.postalCode}
                onChange={(e) => setSpot({ postalCode: e.target.value })} className={inputClass} />
            </div>
            <textarea aria-label="Pickup instructions (optional)" placeholder="Instructions, like which door or when you're usually in (optional)"
              maxLength={500} rows={2} value={address.instructions ?? ""}
              onChange={(e) => setSpot({ instructions: e.target.value })} className={inputClass} />
            <p className="text-xs text-zinc-500">A public spot, like a café or library, is safer than a home address.</p>
          </fieldset>
        )}

        <Toggle checked={settings.localDeliveryEnabled} onChange={(v) => set({ localDeliveryEnabled: v, deliveryRadiusMiles: settings.deliveryRadiusMiles ?? 10 })}
          label="Local delivery" hint={`You deliver it yourself, within a set distance of ${sellerCity ?? "your profile's city"}.`} />
        {settings.localDeliveryEnabled && (
          <div className="grid grid-cols-2 gap-2 pl-7">
            <label className="text-xs text-zinc-300">
              Delivers within
              <select value={settings.deliveryRadiusMiles ?? 10}
                onChange={(e) => set({ deliveryRadiusMiles: Number(e.target.value) })} className={`${inputClass} mt-1`}>
                {DELIVERY_RADIUS_CHOICES.map((m) => <option key={m} value={m}>{m} miles</option>)}
              </select>
            </label>
            <label className="text-xs text-zinc-300">
              Delivery fee ($)
              <input inputMode="decimal" value={deliveryFee} onChange={(e) => setDeliveryFee(e.target.value)} className={`${inputClass} mt-1`} />
            </label>
            {!sellerCity && (
              <p className="col-span-2 text-xs text-brand-red">Add your city and state to your profile, or buyers can&apos;t check delivery.</p>
            )}
          </div>
        )}

        <Toggle checked={settings.shippingEnabled} onChange={(v) => set({ shippingEnabled: v })}
          label="Shipping" hint="You ship it to US addresses for one flat rate per order." />
        {settings.shippingEnabled && (
          <label className="block pl-7 text-xs text-zinc-300">
            Shipping per order ($)
            <input inputMode="decimal" value={shippingFee} onChange={(e) => setShippingFee(e.target.value)} className={`${inputClass} mt-1`} />
          </label>
        )}
      </section>

      <section className="space-y-3 rounded-xl border border-line bg-card p-4">
        <h2 className="text-sm font-semibold">Sizes & stock</h2>
        <Toggle checked={hasSizes} onChange={setHasSizes}
          label="This comes in sizes" hint="Buyers pick a size, and each size has its own stock." />
        {hasSizes && (
          <div className="space-y-3 pl-7">
            <Toggle checked={sizesTracked} onChange={setSizesTracked}
              label="Track how many I have of each size" hint="Leave off for made-to-order work." />
            <SizeEditor rows={sizeRows} onChange={setSizeRows} tracksStock={sizesTracked} />
          </div>
        )}
        {!hasSizes && sizesBaseline !== null && (
          <p className="text-xs text-zinc-400">
            Sizes come off when you save, and their total becomes this listing&apos;s stock. You can change it after saving.
          </p>
        )}
        {!hasSizes && sizesBaseline === null && <Toggle checked={tracksStock} onChange={(v) => { set({ stockQuantity: v ? Number(stock) || 0 : null }); if (v && !stock) setStock("0"); }}
          label="Track how many I have" hint="Checkout holds units while a buyer pays, and the listing shows sold out at zero. Leave off for made-to-order work." />}
        {!hasSizes && sizesBaseline === null && tracksStock && (
          <label className="block pl-7 text-xs text-zinc-300">
            Available now
            <input inputMode="numeric" value={stock} onChange={(e) => { setStock(e.target.value); set({ stockQuantity: Number(e.target.value) || 0 }); }}
              className={`${inputClass} mt-1`} />
          </label>
        )}
      </section>

      {message && (
        <p role={message.tone === "error" ? "alert" : "status"}
          className={message.tone === "error" ? "text-sm text-brand-red" : "text-sm text-emerald-300"}>
          {message.text}
        </p>
      )}
      <Button type="submit" className="w-full" disabled={saving}>
        {saving ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Saving...</> : "Save"}
      </Button>
    </form>
  );
}
