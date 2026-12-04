import Link from "next/link";
import { redirect } from "next/navigation";
import { Package, Receipt } from "lucide-react";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { ButtonLink } from "@/components/ui/button";
import { PageContainer, PageHeader } from "@/components/ui/page-header";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";
import {
  formatCents, orderStatusCopy,
  type FulfillmentStatus, type OrderDisputeStatus, type PaymentStatus,
} from "@/lib/shop-order-status";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 30;
const TONE_BADGE: Record<string, BadgeTone> = { pending: "neutral", success: "success", neutral: "neutral", warning: "warning" };

interface Person { first_name: string | null; last_initial: string | null }
interface ListRow {
  id: string;
  buyer_id: string;
  payment_status: PaymentStatus;
  fulfillment_status: FulfillmentStatus;
  dispute_status: OrderDisputeStatus;
  needs_review: boolean;
  checkout_expires_at: string;
  fulfillment_method: string;
  total_cents: number;
  refunded_cents: number;
  created_at: string;
  lines: { title: string; size_label: string | null; quantity: number }[];
  buyer: Person | null;
  seller: Person | null;
}

const dateFormatter = new Intl.DateTimeFormat("en-US", { dateStyle: "medium" });

function displayName(person: Person | null, fallback: string) {
  if (!person?.first_name) return fallback;
  return person.last_initial ? `${person.first_name} ${person.last_initial}.` : person.first_name;
}

function summary(lines: ListRow["lines"]) {
  if (lines.length === 0) return "Order";
  const title = lines[0].size_label ? `${lines[0].title} (${lines[0].size_label})` : lines[0].title;
  const first = lines[0].quantity > 1 ? `${title} × ${lines[0].quantity}` : title;
  return lines.length > 1 ? `${first} and ${lines.length - 1} more` : first;
}

/** An ISO timestamp from the URL, or null. Used to page back through older orders. */
function parseBefore(value: string | undefined): string | null {
  if (!value) return null;
  const time = Date.parse(value);
  return Number.isNaN(time) ? null : new Date(time).toISOString();
}

export default async function OrdersPage({ searchParams }: { searchParams: { view?: string; before?: string } }) {
  const view = searchParams.view === "sales" ? "sales" : "purchases";
  const before = parseBefore(searchParams.before);

  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  // RLS shows buyers their own orders and sellers only orders that were paid.
  let query = supabase
    .from("nexgigs_shop_orders")
    .select(`
      id, buyer_id, payment_status, fulfillment_status, dispute_status, needs_review, checkout_expires_at,
      fulfillment_method, total_cents, refunded_cents, created_at,
      lines:nexgigs_shop_order_lines(title, size_label, quantity),
      buyer:nexgigs_profiles!buyer_id(first_name, last_initial),
      seller:nexgigs_profiles!seller_id(first_name, last_initial)
    `)
    .eq(view === "sales" ? "seller_id" : "buyer_id", user.id)
    .order("created_at", { ascending: false })
    .limit(PAGE_SIZE + 1);
  if (view === "sales") query = query.not("paid_at", "is", null);
  // Abandoned or failed checkouts took no money; leave them out of the list.
  else query = query.not("payment_status", "in", "(failed,expired,cancelled)");
  if (before) query = query.lt("created_at", before);

  const { data, error } = await query;
  if (error) throw new Error("Could not load your orders");

  const rows = (data ?? []) as unknown as ListRow[];
  const hasMore = rows.length > PAGE_SIZE;
  const orders = rows.slice(0, PAGE_SIZE);
  const role = view === "sales" ? "seller" : "buyer";
  const nextBefore = hasMore ? orders[orders.length - 1].created_at : null;
  const tab = (name: "purchases" | "sales", label: string) => (
    <Link
      href={name === "sales" ? "/orders?view=sales" : "/orders"}
      aria-current={view === name ? "page" : undefined}
      className={cn(
        "inline-flex min-h-10 items-center rounded-full border px-4 text-sm font-medium transition-colors",
        view === name
          ? "border-foreground bg-foreground text-background"
          : "border-line-strong text-fg-muted hover:border-fg-subtle hover:text-foreground",
      )}
    >
      {label}
    </Link>
  );

  return (
    <PageContainer width="narrow">
      <PageHeader title="Orders" description="Everything you've bought or sold in the NexGigs shop." />

      <nav aria-label="Order lists" className="mb-4 flex gap-1">
        {tab("purchases", "Purchases")}
        {tab("sales", "Sales")}
      </nav>

      {orders.length === 0 ? (
        before ? (
          <EmptyState icon={Receipt} title="No older orders" action={<ButtonLink href={view === "sales" ? "/orders?view=sales" : "/orders"} variant="outline">Back to the newest</ButtonLink>} />
        ) : view === "sales" ? (
          <EmptyState icon={Package} title="No sales yet"
            description="Paid orders for your listings show up here."
            action={<ButtonLink href="/shop/sell" variant="outline">List something</ButtonLink>} />
        ) : (
          <EmptyState icon={Receipt} title="No orders yet"
            description="Things you buy in the shop show up here."
            action={<ButtonLink href="/shop" variant="outline">Browse the shop</ButtonLink>} />
        )
      ) : (
        <ul className="divide-y divide-line rounded-card border border-line bg-card shadow-card">
          {orders.map((order) => {
            const other = role === "buyer" ? displayName(order.seller, "a seller") : displayName(order.buyer, "a buyer");
            const status = orderStatusCopy(order, role, other);
            const needsAction = role === "seller" && order.fulfillment_status === "unfulfilled"
              && ["paid", "partially_refunded"].includes(order.payment_status) && !order.needs_review;
            return (
              <li key={order.id}>
                <Link href={`/orders/${order.id}`} className="flex items-start justify-between gap-4 px-4 py-3 hover:bg-surface-raised">
                  <div className="min-w-0">
                    <p className="break-words text-sm font-medium">{summary(order.lines)}</p>
                    <p className="mt-0.5 text-sm text-fg-muted">
                      {role === "buyer" ? `From ${other}` : `To ${other}`} · {dateFormatter.format(new Date(order.created_at))}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <span className="text-sm tabular-nums">{formatCents(order.total_cents)}</span>
                    <Badge tone={needsAction ? "accent" : TONE_BADGE[status.tone]}>
                      {needsAction ? "To do" : status.label}
                    </Badge>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      {nextBefore && (
        <div className="mt-4 flex justify-center">
          <ButtonLink
            href={`/orders?${new URLSearchParams({ ...(view === "sales" ? { view } : {}), before: nextBefore })}`}
            variant="outline"
          >
            Older orders
          </ButtonLink>
        </div>
      )}
    </PageContainer>
  );
}
