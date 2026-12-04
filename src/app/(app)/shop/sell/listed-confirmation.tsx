"use client";

import { CheckCircle2, Share2 } from "lucide-react";
import { type ReactNode } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";

interface ListedConfirmationProps {
  userId: string | null;
  createdItemId: string | null;
  /** Products still need a pickup spot, delivery, sizes and stock, so that becomes the main next step. */
  isProduct: boolean;
  shareCopied: boolean;
  shareFailed: boolean;
  onShare: () => void;
  onListAnother: () => void;
  /** Anything the seller still has to do, shown between the confirmation and the links. */
  children?: ReactNode;
}

/** Shown once the listing is published, with where to go next. */
export function ListedConfirmation({
  userId, createdItemId, isProduct, shareCopied, shareFailed, onShare, onListAnother, children,
}: ListedConfirmationProps) {
  const needsFulfillment = Boolean(createdItemId) && isProduct;

  return (
    <div className="mx-auto max-w-md">
      <div className="rounded-card border border-line bg-card p-6 text-center shadow-card sm:p-8">
        <CheckCircle2 aria-hidden="true" className="mx-auto h-10 w-10 text-success" />
        <h1 className="page-title mt-4">Listed</h1>
        <p className="mt-2 text-sm leading-6 text-fg-muted">Your listing is now live in the NexGigs Shop.</p>
      </div>

      {children && <div className="mt-6">{children}</div>}

      <div className="mt-6 flex flex-col gap-3">
        {needsFulfillment && (
          <ButtonLink href={`/shop/${createdItemId}/fulfillment`} className="w-full">
            Set pickup, delivery, sizes & stock
          </ButtonLink>
        )}
        <ButtonLink href="/shop" variant={needsFulfillment ? "outline" : "primary"} className="w-full">
          View Shop
        </ButtonLink>
        {userId && (
          <ButtonLink href={`/shop/seller/${userId}`} variant="outline" className="w-full">
            View your shop
          </ButtonLink>
        )}
        {createdItemId && (
          <Button variant="outline" className="w-full" onClick={onShare}>
            <Share2 aria-hidden="true" className="h-4 w-4" /> {shareCopied ? "Link copied" : "Share your listing"}
          </Button>
        )}
        {shareFailed && <Notice tone="danger">We couldn&apos;t copy the link. Open your listing and copy its address instead.</Notice>}
        <ButtonLink href="/shop/sell" variant="outline" className="w-full" onClick={onListAnother}>
          List another
        </ButtonLink>
      </div>
    </div>
  );
}
