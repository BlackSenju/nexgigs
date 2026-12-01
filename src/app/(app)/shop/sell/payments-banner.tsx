"use client";

import { CreditCard } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { cn } from "@/lib/utils";

export type StripeStatus = "loading" | "not_connected" | "incomplete" | "active";

/** Whether the seller can be paid yet, with the way to set it up if not. */
export function PaymentsBanner({ status, connecting, error, onConnect, className }: {
  status: StripeStatus;
  connecting: boolean;
  error: string | null;
  onConnect: () => void;
  className?: string;
}) {
  if (status === "loading") return null;

  if (status === "active") {
    return (
      <Notice tone="success" className={className}>
        Payments are set up. You&apos;ll get paid directly to your bank or debit card.
      </Notice>
    );
  }

  return (
    <div className={cn("space-y-3", className)}>
      <Notice tone="warning" title="Set up payments to get paid">
        <p>Connect your bank account or debit card to receive money when someone buys from you.</p>
        <p className="mt-1 text-xs leading-5 text-fg-subtle">You can still list items now and set up payments later.</p>
        <Button variant="outline" size="sm" className="mt-3" loading={connecting} onClick={onConnect}>
          {!connecting && <CreditCard aria-hidden="true" className="h-4 w-4" />}
          {connecting ? "Setting up" : "Set Up Payments"}
        </Button>
      </Notice>
      {error && <Notice tone="danger">{error}</Notice>}
    </div>
  );
}
