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

  const blockButton = member && blocked === false && (
    <Button type="button" size="sm" variant="ghost" onClick={() => setConfirming(true)} className="text-fg-muted">
      <Ban className="h-3.5 w-3.5" aria-hidden="true" /> {compact ? "Block" : `Block ${member.name}`}
    </Button>
  );

  return (
    <div className={cn("flex flex-wrap items-center gap-1", className)}>
      <Button type="button" size="sm" variant="ghost" onClick={() => setReporting(true)} className="text-fg-muted">
        <Flag className="h-3.5 w-3.5" aria-hidden="true" /> Report
      </Button>
      {member && blocked !== null && (
        blocked ? (
          <Button type="button" size="sm" variant="ghost" onClick={() => setConfirming(true)} className="text-fg-muted">
            <Ban className="h-3.5 w-3.5" aria-hidden="true" /> Unblock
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
