"use client";

// The seller's controls on a paid order: mark it fulfilled, refund some or
// all of it, or cancel it before fulfilling. The server re-checks everything.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input, Textarea } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { markOrderFulfilled, refundOrder } from "@/lib/actions/shop-orders";
import { formatCents } from "@/lib/shop-order-status";
import { REFUND_REASON_MAX, parseRefundAmount } from "@/lib/shop-refunds";

interface Props {
  orderId: string;
  actionLabel: string;
  canFulfill: boolean;
  canRefund: boolean;
  canCancel: boolean;
  /** What is left to refund, in cents. */
  refundableCents: number;
}

type Feedback = { tone: "success" | "danger"; text: string } | null;
type Pending = "fulfill" | "refund" | "cancel" | null;

const newKey = () => crypto.randomUUID();

export function SellerActions({ orderId, actionLabel, canFulfill, canRefund, canCancel, refundableCents }: Props) {
  const router = useRouter();
  const [busy, startTransition] = useTransition();
  const [pending, setPending] = useState<Pending>(null);
  const [confirm, setConfirm] = useState<"refund" | "cancel" | null>(null);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [refundOpen, setRefundOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [amountError, setAmountError] = useState<string | undefined>();
  const [reason, setReason] = useState("");
  // One key per refund attempt, kept across retries so a retry after a
  // network error can never refund twice. Replaced once Stripe answers.
  const [refundKey, setRefundKey] = useState(newKey);
  const [cancelKey, setCancelKey] = useState(newKey);

  const refundable = refundableCents > 0;

  function run(kind: Exclude<Pending, null>, task: () => Promise<{ ok: boolean; error?: string; message?: string }>) {
    setPending(kind);
    setFeedback(null);
    startTransition(async () => {
      const result = await task();
      setPending(null);
      setConfirm(null);
      if (result.ok) {
        setFeedback({ tone: "success", text: result.message ?? "Saved." });
        if (kind === "refund") { setRefundKey(newKey()); setRefundOpen(false); setAmount(""); setReason(""); }
        if (kind === "cancel") setCancelKey(newKey());
        router.refresh();
      } else {
        setFeedback({ tone: "danger", text: result.error ?? "Something went wrong. Try again." });
      }
    });
  }

  function reviewRefund() {
    const parsed = amount.trim() === ""
      ? ({ ok: true, cents: refundableCents } as const)
      : parseRefundAmount(amount, refundableCents);
    if (!parsed.ok) { setAmountError(parsed.error); return; }
    setAmountError(undefined);
    setAmount((parsed.cents / 100).toFixed(2));
    setConfirm("refund");
  }

  const refundCents = (() => {
    const parsed = amount.trim() === "" ? null : parseRefundAmount(amount, refundableCents);
    return parsed?.ok ? parsed.cents : refundableCents;
  })();

  if (!canFulfill && !(canRefund && refundable) && !(canCancel && refundable)) return null;

  return (
    <section aria-labelledby="seller-actions" className="space-y-3 rounded-card border border-line bg-card p-4 shadow-card sm:p-5">
      <h2 id="seller-actions" className="scroll-mt-24 text-sm font-semibold">Manage this order</h2>

      <div className="flex flex-wrap gap-2">
        {canFulfill && (
          <Button loading={busy && pending === "fulfill"} disabled={busy}
            onClick={() => run("fulfill", () => markOrderFulfilled(orderId))}>
            {actionLabel}
          </Button>
        )}
        {canRefund && refundable && !refundOpen && (
          <Button variant="outline" disabled={busy} onClick={() => { setRefundOpen(true); setFeedback(null); }}>
            Refund
          </Button>
        )}
        {canCancel && refundable && (
          <Button variant="ghost" disabled={busy} onClick={() => setConfirm("cancel")}>
            Cancel order
          </Button>
        )}
      </div>

      {refundOpen && (
        <form
          className="space-y-3 border-t border-line pt-3"
          onSubmit={(event) => { event.preventDefault(); reviewRefund(); }}
        >
          <Input
            label="Amount to refund"
            inputMode="decimal"
            placeholder={(refundableCents / 100).toFixed(2)}
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            error={amountError}
            hint={`Leave empty to refund everything left: ${formatCents(refundableCents)}.`}
          />
          <Textarea
            label="Reason (optional, the buyer sees it)"
            rows={2}
            maxLength={REFUND_REASON_MAX}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="secondary" disabled={busy}>Review refund</Button>
            <Button type="button" variant="ghost" disabled={busy}
              onClick={() => { setRefundOpen(false); setAmountError(undefined); }}>
              Keep the order as it is
            </Button>
          </div>
        </form>
      )}

      {feedback && <Notice tone={feedback.tone}>{feedback.text}</Notice>}

      <p className="text-xs leading-5 text-fg-muted">
        Refunds come out of your share and the NexGigs fee on the refunded part is returned, so neither of you pays a fee on money that goes back.
      </p>

      <ConfirmDialog
        open={confirm === "refund"}
        title={`Refund ${formatCents(refundCents)}?`}
        description="Stripe sends it back to the buyer's card. You can't undo a refund."
        confirmLabel={`Refund ${formatCents(refundCents)}`}
        confirmVariant="danger"
        busy={busy && pending === "refund"}
        onCancel={() => setConfirm(null)}
        onConfirm={() => run("refund", () => refundOrder({
          orderId, requestKey: refundKey, cancel: false, reason,
          amountCents: refundCents === refundableCents && amount.trim() === "" ? null : refundCents,
        }))}
      />
      <ConfirmDialog
        open={confirm === "cancel"}
        title="Cancel this order?"
        description={`The buyer gets ${formatCents(refundableCents)} back and any stock it held goes back on sale. You can't undo this.`}
        confirmLabel="Cancel and refund"
        cancelLabel="Keep the order"
        confirmVariant="danger"
        busy={busy && pending === "cancel"}
        onCancel={() => setConfirm(null)}
        onConfirm={() => run("cancel", () => refundOrder({
          orderId, requestKey: cancelKey, cancel: true, amountCents: null, reason: "",
        }))}
      />
    </section>
  );
}
