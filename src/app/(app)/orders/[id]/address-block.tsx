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
    <section aria-label={heading} className="rounded-card border border-line bg-card p-4 text-sm shadow-card">
      <h2 className="flex items-center gap-2 font-semibold text-foreground">
        <MapPin aria-hidden="true" className="h-4 w-4 text-fg-muted" />
        {heading}
      </h2>
      <address className="mt-2 not-italic leading-relaxed text-foreground">
        {name && <>{name}<br /></>}
        {address.line1}<br />
        {address.line2 && <>{address.line2}<br /></>}
        {address.city}, {address.state} {address.postal_code}
      </address>
      {note && <p className="mt-2 whitespace-pre-line text-fg-muted">{note}</p>}
    </section>
  );
}
