"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Notice } from "@/components/ui/notice";
import { cancelMyPlan } from "@/lib/actions/plan";
import { formatPlanDate, planName, type MyPlan } from "@/lib/plan-billing";

/** What's happening with the plan, in one or two sentences. */
export function planStatusText(plan: MyPlan): string {
  const date = plan.date ? formatPlanDate(plan.date) : null;
  if (plan.kind === "founder") return `Free with your Founding 100 spot${date ? ` until ${date}` : ""}.`;
  if (plan.kind === "granted") return `Added to your account by NexGigs${date ? ` until ${date}` : ""}. You aren't charged for it.`;
  switch (plan.state) {
    case "late":
      return `Your last payment didn't go through. Fix it by ${date} to keep your plan's features.`;
    case "paused":
      return "Your payment didn't go through, so your plan's features are paused. They come back once it's paid.";
    case "ending":
      return `Cancelled. You keep your plan until ${date ?? "the end of the month you paid for"}, and you won't be charged again.`;
    case "changing":
      return `Changes to ${planName(plan.nextTier ?? "")} on ${date ?? "your next billing date"}.`;
    default:
      return date ? `Renews on ${date}.` : "Billed monthly.";
  }
}

/** What cancelling does, shown before it happens. */
export function cancelText(plan: MyPlan): string {
  if (plan.state === "late" || plan.state === "paused") {
    return "Your plan ends now. You won't be charged for the payment that didn't go through.";
  }
  const until = plan.date ? formatPlanDate(plan.date) : "the end of the month you paid for";
  const dropped = plan.state === "changing" ? " Your switch to the cheaper plan won't happen." : "";
  return `You keep your plan until ${until}, then it ends and you won't be charged again.${dropped}`;
}

const OPEN_FAILED = "We couldn't open your billing page. Please try again.";

/** The member's plan, with cancelling, and the way to their card and receipts on Stripe's page. */
export function YourPlanCard({ plan, onChange }: { plan: MyPlan; onChange: (plan: MyPlan) => void }) {
  const [busy, setBusy] = useState<"billing" | "cancel" | null>(null);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (plan.kind === "free") return null;

  const problem = plan.state === "late" || plan.state === "paused";

  async function openBilling() {
    setBusy("billing");
    setError(null);
    try {
      const data = await (await fetch("/api/stripe/portal", { method: "POST" })).json();
      if (typeof data.url === "string") {
        window.location.href = data.url;
        return;
      }
      setError(typeof data.error === "string" ? data.error : OPEN_FAILED);
    } catch {
      setError("We couldn't open your billing page. Check your connection and try again.");
    }
    setBusy(null);
  }

  async function cancel() {
    setAsking(false);
    setBusy("cancel");
    setError(null);
    try {
      const result = await cancelMyPlan();
      if (result.ok) onChange(result.plan);
      else setError(result.error);
    } catch {
      setError("We couldn't cancel your plan. Check your connection and try again.");
    }
    setBusy(null);
  }

  const label = (action: "billing" | "cancel", text: string) => (
    <>{busy === action && <Loader2 aria-hidden="true" className="mr-2 h-4 w-4 animate-spin" />}{text}</>
  );

  return (
    <section aria-labelledby="your-plan" className="mb-6 rounded-xl border border-line bg-card p-4">
      <h2 id="your-plan" className="text-xs font-medium text-fg-muted">Your plan</h2>
      <p className="mt-0.5 text-lg font-bold text-foreground">{planName(plan.tier)}</p>
      {problem
        ? <Notice tone={plan.state === "paused" ? "danger" : "warning"} className="mt-3">{planStatusText(plan)}</Notice>
        : <p className="mt-1 text-sm text-fg-muted">{planStatusText(plan)}</p>}
      {plan.kind === "paid" && (
        <>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant={problem ? "primary" : "secondary"} disabled={busy !== null} onClick={openBilling}>
              {label("billing", problem ? "Fix my payment" : "Manage billing")}
            </Button>
            {plan.state !== "ending" && (
              <Button variant="outline" disabled={busy !== null} onClick={() => setAsking(true)}>
                {label("cancel", "Cancel plan")}
              </Button>
            )}
          </div>
          <p className="mt-3 text-xs text-fg-muted">
            {plan.state === "ending"
              ? "Changed your mind? Choose Manage billing to keep your plan."
              : "Update your card and see receipts on Stripe, our payment partner."}
          </p>
        </>
      )}
      {error && <Notice tone="danger" className="mt-3">{error}</Notice>}
      <ConfirmDialog
        open={asking}
        title={`Cancel ${planName(plan.tier)}?`}
        description={cancelText(plan)}
        confirmLabel="Cancel my plan"
        cancelLabel="Keep my plan"
        onConfirm={() => { void cancel(); }}
        onCancel={() => setAsking(false)}
      />
    </section>
  );
}
