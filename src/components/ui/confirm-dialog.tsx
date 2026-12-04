"use client";

import { Loader2 } from "lucide-react";
import { type ReactNode, useEffect, useId, useRef } from "react";
import { Button, type ButtonVariant } from "@/components/ui/button";

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  /** What will happen, and whether it can be undone. */
  description?: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  /** `danger` for deletes and other things that can't be undone. */
  confirmVariant?: ButtonVariant;
  /** Disables both buttons while the action runs. */
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * Asks before doing something that matters. Replaces `window.confirm`: it is
 * a native <dialog>, so focus is trapped and Escape cancels.
 */
export function ConfirmDialog({
  open, title, description, confirmLabel, cancelLabel = "Cancel", confirmVariant = "primary",
  busy = false, onConfirm, onCancel,
}: ConfirmDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      // Escape and the backdrop both count as "no".
      onCancel={(event) => { event.preventDefault(); if (!busy) onCancel(); }}
      onClick={(event) => { if (event.target === ref.current && !busy) onCancel(); }}
      className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-card border border-line bg-surface-raised p-0 text-foreground shadow-pop backdrop:bg-black/70"
    >
      <div className="p-6">
        <h2 id={titleId} className="text-lg font-semibold">{title}</h2>
        {description && (
          <div id={descriptionId} className="mt-2 text-sm leading-6 text-fg-muted">{description}</div>
        )}
        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>{cancelLabel}</Button>
          {/* aria-disabled, not disabled, so focus stays inside the dialog while it works. */}
          <Button
            type="button"
            variant={confirmVariant}
            aria-disabled={busy}
            aria-busy={busy}
            onClick={() => { if (!busy) onConfirm(); }}
          >
            {busy && <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />}
            {confirmLabel}
          </Button>
        </div>
      </div>
    </dialog>
  );
}
