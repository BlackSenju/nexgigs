import Link from "next/link";
import { SafetyActions } from "@/components/safety/safety-actions";
import { notFound, redirect } from "next/navigation";
import { LifeBuoy, MessageCircle, Receipt } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";
import {
  bouncedRefundCents, disputeNote, formatCents, fulfillmentWords, orderStatusCopy, sellerCanAct, sellerPayoutCents,
  type FulfillmentStatus, type OrderDisputeStatus, type PaymentStatus,
} from "@/lib/shop-order-status";
import { refundableCents, type RefundRow } from "@/lib/shop-refunds";
import { StatusRefresh } from "./status-refresh";
import { AddressBlock, type AddressLike } from "./address-block";
import { SellerActions } from "./seller-actions";
import { ReviewForm, Stars } from "./review-form";
import { reviewWindowOpen } from "@/lib/shop-reviews";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// How each payment state looks: a border and tint for the box, and a badge.
const TONES = {
  pending: { box: "border-line-strong bg-surface-raised", badge: "neutral", word: "In progress" },
  success: { box: "border-success/30 bg-success/10", badge: "success", word: "Confirmed" },
  neutral: { box: "border-line-strong bg-card", badge: "neutral", word: "Closed" },
  warning: { box: "border-warning/30 bg-warning/10", badge: "warning", word: "Needs attention" },
} as const;

const METHOD_LABELS: Record<string, string> = {
  digital: "Digital delivery",
  service: "Service",
  pickup: "Pickup",
  local_delivery: "Local delivery",
  shipping: "Shipping",
};

interface Person { id?: string; first_name: string | null; last_initial: string | null }
interface OrderRow {
  id: string;
  buyer_id: string;
  seller_id: string;
  payment_status: PaymentStatus;
  fulfillment_status: FulfillmentStatus;
  fulfilled_at: string | null;
  dispute_status: OrderDisputeStatus;
  needs_review: boolean;
  checkout_expires_at: string;
  fulfillment_method: string;
  subtotal_cents: number;
  shipping_cents: number;
  delivery_cents: number;
  total_cents: number;
  platform_fee_cents: number;
  refunded_cents: number;
  created_at: string;
  paid_at: string | null;
  lines: { id: string; item_id: string | null; title: string; tier: string | null; size_label: string | null; quantity: number; line_total_cents: number }[];
  buyer: Person | null;
  seller: Person | null;
  address: (AddressLike & { recipient_name: string }) | null;
  refunds: (RefundRow & { id: string; reason: string | null; cancels_order: boolean; created_at: string })[];
  review: OrderReview | OrderReview[] | null;
}

interface OrderReview { rating: number; comment: string | null }

interface PickupSpot extends AddressLike { instructions: string | null }

function displayName(person: Person | null, fallback: string) {
  if (!person?.first_name) return fallback;
  return person.last_initial ? `${person.first_name} ${person.last_initial}.` : person.first_name;
}

const dateFormatter = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" });

export default async function OrderPage({ params, searchParams }: {
  params: { id: string };
  searchParams: { checkout?: string };
}) {
  if (!UUID.test(params.id)) notFound();

  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  // RLS returns the order only to its buyer, or to its seller once paid.
  const { data, error } = await supabase
    .from("nexgigs_shop_orders")
    .select(`
      id, buyer_id, seller_id, payment_status, fulfillment_status, fulfilled_at, dispute_status, needs_review, checkout_expires_at, fulfillment_method,
      subtotal_cents, shipping_cents, delivery_cents, total_cents, platform_fee_cents, refunded_cents, created_at, paid_at,
      lines:nexgigs_shop_order_lines(id, item_id, title, tier, size_label, quantity, line_total_cents),
      address:nexgigs_shop_order_addresses(recipient_name, line1, line2, city, state, postal_code),
      refunds:nexgigs_shop_order_refunds(id, amount_cents, reason, status, cancels_order, created_at),
      review:nexgigs_shop_order_reviews(rating, comment),
      buyer:nexgigs_profiles!buyer_id(first_name, last_initial),
      seller:nexgigs_profiles!seller_id(id, first_name, last_initial)
    `)
    .eq("id", params.id)
    .maybeSingle();

  if (error) throw new Error("Could not load this order");
  if (!data) notFound();

  const order = data as unknown as OrderRow;
  const role = order.buyer_id === user.id ? "buyer" : "seller";
  const otherParty = role === "buyer" ? displayName(order.seller, "The seller") : displayName(order.buyer, "the buyer");
  const refunds = [...(order.refunds ?? [])].sort((a, b) => a.created_at.localeCompare(b.created_at));
  const bounced = bouncedRefundCents(order.needs_review, refunds);
  // A refund Stripe declined straight away changed nothing, so it stays out of
  // the list; only the newest one, when it bounced and holds the order, shows.
  const shownRefunds = refunds.filter((r, i) => r.status !== "failed" || (bounced !== null && i === refunds.length - 1));
  const status = orderStatusCopy({ ...order, bounced_refund_cents: bounced }, role, otherParty);
  const dispute = disputeNote(order.dispute_status);
  const payout = role === "seller" ? sellerPayoutCents(order) : null;
  // "Paid" wording only once Stripe has confirmed money moved; an unpaid,
  // failed, expired or cancelled checkout shows a plain total.
  const paymentTaken = ["paid", "refunded", "partially_refunded"].includes(order.payment_status);
  const returned = searchParams.checkout === "returned" && status.pending;

  // The seller always sees their own spot; the buyer only once paid. The
  // function decides, so the spot never reaches this page otherwise.
  let pickupSpot: PickupSpot | null = null;
  if (order.fulfillment_method === "pickup") {
    const { data: spot, error: spotError } = await supabase.rpc("nexgigs_shop_order_pickup_spot", { p_order_id: order.id });
    if (spotError) console.error("Pickup spot could not be loaded", order.id, spotError.code);
    pickupSpot = (spot as PickupSpot | null) ?? null;
  }
  const actions = role === "seller" ? sellerCanAct(order) : null;
  const leftToRefund = refundableCents(order.total_cents, order.refunded_cents, refunds);
  // One review per order; PostgREST may hand it back as a one-item list.
  const review = (Array.isArray(order.review) ? order.review[0] : order.review) ?? null;
  const canReview = role === "buyer" && reviewWindowOpen(order);
  const charges = [
    ["Shipping", order.shipping_cents],
    ["Local delivery", order.delivery_cents],
  ].filter(([, cents]) => Number(cents) > 0) as [string, number][];

  return (
    <div className="mx-auto max-w-2xl space-y-6 px-4 py-6 sm:px-8 sm:py-10">
      <header>
        <p className="flex items-center gap-2 text-sm text-fg-muted">
          <Receipt aria-hidden="true" className="h-4 w-4" />
          {role === "buyer" ? "Your order" : "Order from your shop"} · {dateFormatter.format(new Date(order.created_at))}
        </p>
        <h1 className="page-title mt-1">Order {order.id.slice(0, 8).toUpperCase()}</h1>
        <Link href={role === "buyer" ? "/orders" : "/orders?view=sales"} className="mt-1 inline-block text-sm text-fg-muted underline underline-offset-2 hover:text-foreground">
          {role === "buyer" ? "All your orders" : "All your sales"}
        </Link>
      </header>

      <section role="status" aria-live="polite" className={cn("rounded-card border p-4 sm:p-5", TONES[status.tone].box)}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-base font-semibold text-foreground">
            {returned ? "Thanks. Stripe is confirming your payment" : status.label}
          </p>
          <Badge tone={TONES[status.tone].badge}>{TONES[status.tone].word}</Badge>
        </div>
        <p className="mt-1.5 text-sm leading-6 text-fg-muted">{status.detail}</p>
        {dispute && <p className="mt-2 text-sm leading-6 text-fg-muted">{dispute}</p>}
      </section>
      {status.pending && <StatusRefresh />}

      {order.paid_at && (
        <div className="flex flex-wrap gap-2">
          {bounced !== null && (
            <ButtonLink href="/support">
              <LifeBuoy aria-hidden="true" className="h-4 w-4" />
              Contact support
            </ButtonLink>
          )}
          <ButtonLink href={`/messages?order=${order.id}`} variant="outline">
            <MessageCircle aria-hidden="true" className="h-4 w-4" />
            {role === "buyer" ? `Message ${otherParty}` : "Message the buyer"}
          </ButtonLink>
          <SafetyActions
            target={{ type: "order", id: order.id }}
            member={{ id: role === "buyer" ? order.seller_id : order.buyer_id, name: otherParty }}
          />
        </div>
      )}

      {actions && (
        <SellerActions
          orderId={order.id}
          actionLabel={fulfillmentWords(order.fulfillment_method).action}
          canFulfill={actions.fulfill}
          canRefund={actions.refund}
          canCancel={actions.cancel}
          refundableCents={leftToRefund}
        />
      )}

      <section aria-labelledby="order-items" className="rounded-card border border-line bg-card shadow-card">
        <h2 id="order-items" className="border-b border-line px-4 py-3 text-sm font-semibold">
          {METHOD_LABELS[order.fulfillment_method] ?? "Order"} from {role === "buyer" ? otherParty : "your shop"}
        </h2>
        <ul className="divide-y divide-line">
          {order.lines.map((line) => (
            <li key={line.id} className="flex items-start justify-between gap-4 px-4 py-3 text-sm">
              <div className="min-w-0">
                {line.item_id ? (
                  <Link href={`/shop/${line.item_id}`} className="break-words font-medium hover:underline">{line.title}</Link>
                ) : (
                  <span className="break-words font-medium">{line.title}</span>
                )}
                <p className="mt-0.5 text-fg-muted">
                  {[line.tier && `${line.tier[0].toUpperCase()}${line.tier.slice(1)} package`,
                    line.size_label && `Size ${line.size_label}`, `Qty ${line.quantity}`]
                    .filter(Boolean).join(" · ")}
                </p>
              </div>
              <span className="shrink-0 tabular-nums">{formatCents(line.line_total_cents)}</span>
            </li>
          ))}
        </ul>
        <dl className="space-y-1.5 border-t border-line px-4 py-3 text-sm">
          {charges.length > 0 && (
            <div className="flex justify-between text-fg-muted">
              <dt>Items</dt><dd className="tabular-nums">{formatCents(order.subtotal_cents)}</dd>
            </div>
          )}
          {charges.map(([label, cents]) => (
            <div key={label} className="flex justify-between text-fg-muted">
              <dt>{label}</dt><dd className="tabular-nums">{formatCents(cents)}</dd>
            </div>
          ))}
          <div className="flex justify-between font-semibold text-foreground">
            <dt>{!paymentTaken ? "Total" : role === "buyer" ? "Total you paid" : "Buyer paid"}</dt><dd className="tabular-nums">{formatCents(order.total_cents)}</dd>
          </div>
          {order.refunded_cents > 0 && (
            <div className="flex justify-between text-fg-muted">
              <dt>Refunded</dt><dd className="tabular-nums">−{formatCents(order.refunded_cents)}</dd>
            </div>
          )}
          {role === "seller" && (
            <div className="flex justify-between text-fg-muted">
              <dt>NexGigs fee</dt><dd className="tabular-nums">−{formatCents(order.platform_fee_cents)}</dd>
            </div>
          )}
          {payout !== null && (
            <div className="mt-2 flex justify-between border-t border-line pt-3 font-semibold text-foreground">
              <dt>You get, paid out by Stripe</dt><dd className="tabular-nums">{formatCents(payout)}</dd>
            </div>
          )}
        </dl>
      </section>

      {order.address && (
        <AddressBlock
          heading={order.fulfillment_method === "shipping" ? "Ship to" : "Deliver to"}
          name={order.address.recipient_name}
          address={order.address}
        />
      )}
      {order.fulfillment_method === "pickup" && ["awaiting_payment", "paid", "partially_refunded"].includes(order.payment_status) && (
        pickupSpot ? (
          <AddressBlock
            heading={role === "seller" ? "Your pickup spot" : "Pickup spot"}
            address={pickupSpot}
            note={pickupSpot.instructions}
          />
        ) : (
          <p className="rounded-card border border-line bg-card p-4 text-sm leading-6 text-fg-muted">
            {role === "buyer" && (!order.paid_at || order.needs_review)
              ? "The pickup spot is shown here once your payment is confirmed."
              : `Message ${role === "buyer" ? otherParty : "the buyer"} to agree where to meet.`}
          </p>
        )
      )}

      {role === "buyer" && (
        <ReviewForm orderId={order.id} sellerName={otherParty} existing={review} canEdit={canReview} />
      )}
      {role === "seller" && review && (
        <section aria-labelledby="order-review" className="space-y-2 rounded-card border border-line bg-card p-4 shadow-card sm:p-5">
          <h2 id="order-review" className="scroll-mt-24 text-sm font-semibold">{otherParty}&apos;s review</h2>
          <Stars rating={review.rating} />
          {review.comment && <p className="break-words text-sm leading-6 text-fg-muted">{review.comment}</p>}
        </section>
      )}

      {shownRefunds.length > 0 && (
        <section aria-labelledby="order-refunds" className="rounded-card border border-line bg-card shadow-card">
          <h2 id="order-refunds" className="scroll-mt-24 border-b border-line px-4 py-3 text-sm font-semibold">Refunds</h2>
          <ul className="divide-y divide-line">
            {shownRefunds.map((refund) => (
              <li key={refund.id} className="flex items-start justify-between gap-4 px-4 py-3 text-sm">
                <div className="min-w-0">
                  <p className="font-medium">
                    {refund.status === "failed"
                      ? (refund.cancels_order ? "Cancellation refund" : "Refund from the seller")
                      : (refund.cancels_order ? "Cancelled by the seller" : "Refund from the seller")}
                    {refund.status === "requested" && <span className="text-fg-muted"> · waiting on Stripe</span>}
                    {refund.status === "failed" && <span className="text-warning"> · didn&apos;t go through</span>}
                  </p>
                  <p className="mt-0.5 text-fg-muted">
                    {dateFormatter.format(new Date(refund.created_at))}
                    {refund.reason && <> · <span className="break-words">{refund.reason}</span></>}
                  </p>
                </div>
                <span className={cn("shrink-0 tabular-nums", refund.status === "failed" && "text-fg-muted line-through")}>
                  {formatCents(refund.amount_cents)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="text-sm leading-6 text-fg-muted">
        {role === "buyer" ? (
          <>Questions about this order, or need a refund?{" "}
            {order.paid_at ? (
              <Link href={`/messages?order=${order.id}`} className="font-medium text-foreground underline underline-offset-2 hover:text-fg-muted">Message {otherParty}</Link>
            ) : <>Message {otherParty}</>}
            {/* "Gil G." already ends the sentence. */}
            {otherParty.endsWith(".") ? "" : "."}
            {" "}If you can&apos;t sort it out together,{" "}
            <Link href="/support" className="font-medium text-foreground underline underline-offset-2 hover:text-fg-muted">contact NexGigs support</Link>.
            {order.seller?.id && (
              <> You can also see <Link href={`/shop/seller/${order.seller.id}`} className="font-medium text-foreground underline underline-offset-2 hover:text-fg-muted">their other listings</Link>.</>
            )}
          </>
        ) : (
          <>Refunds go back to the buyer&apos;s card through Stripe. If something about this payment looks wrong,{" "}
            <Link href="/support" className="font-medium text-foreground underline underline-offset-2 hover:text-fg-muted">contact NexGigs support</Link>.</>
        )}
      </p>
    </div>
  );
}
