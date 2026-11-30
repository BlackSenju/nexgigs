import { MapPin } from "lucide-react";

export interface AddressLike {
  line1: string;
  line2: string | null;
  city: string;
  state: string;
  postal_code: string;
}

/** A private address on an order page: only rendered for someone RLS lets see it. */
export function AddressBlock({ heading, name, address, note }: {
  heading: string;
  name?: string;
  address: AddressLike;
  note?: string | null;
}) {
  return (
    <section aria-label={heading} className="rounded-xl border border-line bg-card p-4 text-sm">
      <h2 className="flex items-center gap-2 font-semibold">
        <MapPin aria-hidden="true" className="h-4 w-4 text-brand-orange" />
        {heading}
      </h2>
      <address className="mt-2 not-italic leading-relaxed text-zinc-300">
        {name && <>{name}<br /></>}
        {address.line1}<br />
        {address.line2 && <>{address.line2}<br /></>}
        {address.city}, {address.state} {address.postal_code}
      </address>
      {note && <p className="mt-2 whitespace-pre-line text-zinc-400">{note}</p>}
    </section>
  );
}
