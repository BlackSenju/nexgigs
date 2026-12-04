"use client";

import { useEffect, useState } from "react";
import { Ban, Flag } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ReportDialog } from "@/components/safety/report-dialog";
import { blockMember, isBlocking, unblockMember } from "@/lib/actions/safety";
import { askAbout, type ReportTarget } from "@/lib/safety";
import { cn } from "@/lib/utils";

interface SafetyActionsProps {
  /** What "Report" reports. */
  target: { type: ReportTarget; id: string };
  /** The member behind it, for "Block". Leave out on your own things. */
  member?: { id: string; name: string } | null;
  /** "Block" without the name, for tight spaces like a chat header. */
  compact?: boolean;
  className?: string;
}

/** "Report" and "Block" for a member, listing, shop, gig, message or order. */
export function SafetyActions({ target, member, compact = false, className }: SafetyActionsProps) {
  const [reporting, setReporting] = useState(false);
  const [blocked, setBlocked] = useState<boolean | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const memberId = member?.id;
  useEffect(() => {
    let live = true;
    if (memberId) void isBlocking(memberId).then((value) => { if (live) setBlocked(value); });
    return () => { live = false; };
  }, [memberId]);

  async function toggleBlock() {
    if (!member) return;
    setBusy(true);
    setError(null);
    const result = blocked ? await unblockMember(member.id) : await blockMember(member.id);
    setBusy(false);
    setConfirming(false);
    if (!result.ok) { setError(result.error); return; }
    setBlocked(!blocked);
  }

  // In compact mode (the chat header) phones get the icons alone, so the name
  // next to them has room. Screen readers still hear the word, and a tooltip shows it.
  const label = (text: string) => (compact ? <span className="sr-only sm:not-sr-only">{text}</span> : text);

  const blockButton = member && blocked === false && (
    <Button type="button" size="sm" variant="ghost" onClick={() => setConfirming(true)} className="text-fg-muted" title={compact ? "Block" : undefined}>
      <Ban className="h-3.5 w-3.5" aria-hidden="true" /> {compact ? label("Block") : `Block ${member.name}`}
    </Button>
  );

  return (
    <div className={cn("flex flex-wrap items-center gap-1", className)}>
      <Button type="button" size="sm" variant="ghost" onClick={() => setReporting(true)} className="text-fg-muted" title={compact ? "Report" : undefined}>
        <Flag className="h-3.5 w-3.5" aria-hidden="true" /> {label("Report")}
      </Button>
      {member && blocked !== null && (
        blocked ? (
          <Button type="button" size="sm" variant="ghost" onClick={() => setConfirming(true)} className="text-fg-muted" title={compact ? "Unblock" : undefined}>
            <Ban className="h-3.5 w-3.5" aria-hidden="true" /> {label("Unblock")}
          </Button>
        ) : blockButton
      )}
      {error && <p role="alert" className="w-full text-xs text-brand-red">{error}</p>}

      <ReportDialog
        open={reporting}
        targetType={target.type}
        targetId={target.id}
        onClose={() => setReporting(false)}
        afterSent={blockButton}
      />
      {member && (
        <ConfirmDialog
          open={confirming}
          title={askAbout(blocked ? "Unblock" : "Block", member.name)}
          description={blocked
            ? "You'll be able to message each other and buy from each other again, and see each other's listings."
            : "Neither of you will be able to message or buy from the other, and you won't see each other's listings or shop. Orders already under way still finish. They won't be told. You can unblock them in Settings."}
          confirmLabel={blocked ? "Unblock" : "Block"}
          confirmVariant={blocked ? "primary" : "danger"}
          busy={busy}
          onConfirm={toggleBlock}
          onCancel={() => setConfirming(false)}
        />
      )}
    </div>
  );
}
