"use client";

import { useState } from "react";
import { BadgeCheck, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { adminLinkFounder, adminUnlinkFounder, type AdminFounder } from "@/lib/actions/admin-founders";
import { FOUNDER_PERK_PLAN_INFO } from "@/lib/founder-perks";

/**
 * Founder perks in the Founders tab: who has their badge, and a way to link
 * a founder whose NexGigs account uses a different email from /founders.
 * Same-email accounts link by themselves when they sign in.
 */
export function FounderLinkPanel({ founders, onChanged }: { founders: AdminFounder[]; onChanged: () => Promise<void> }) {
  const numbered = founders.filter((f) => f.founderNumber !== null).sort((a, b) => a.founderNumber! - b.founderNumber!);
  const unlinked = numbered.filter((f) => !f.linkedUserId);
  const [founderId, setFounderId] = useState("");
  const [email, setEmail] = useState("");
  const [working, setWorking] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // The founder whose Unlink is waiting on "are you sure".
  const [unlinking, setUnlinking] = useState<AdminFounder | null>(null);

  async function link() {
    setWorking("link");
    setNotice(null);
    const result = await adminLinkFounder(founderId, email);
    setWorking(null);
    if (!result.ok) {
      setNotice(result.error);
      return;
    }
    setNotice(`Linked. That account now shows Founding member #${result.founderNumber} and can pick its free plan in Settings.`);
    setFounderId("");
    setEmail("");
    await onChanged();
  }

  async function unlink(f: AdminFounder) {
    setWorking(f.id);
    setNotice(null);
    const result = await adminUnlinkFounder(f.id);
    setWorking(null);
    setUnlinking(null);
    setNotice(result.ok ? `Unlinked #${f.founderNumber}.` : result.error);
    if (result.ok) await onChanged();
  }

  return (
    <section className="p-4 rounded-xl bg-card border border-zinc-800 space-y-3">
      <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
        <BadgeCheck className="w-4 h-4 text-accent-ink" />
        Founder perks ({numbered.length - unlinked.length} of {numbered.length} linked)
      </h3>
      <p className="text-xs text-zinc-400">
        A founder gets the badge and picks a free plan once they sign in to NexGigs with the email they used on /founders.
        If they signed up with a different email, link them here. Unlink is for fixing a link made to the wrong account.
      </p>

      {unlinked.length > 0 && (
        <div className="flex flex-wrap gap-2 items-center">
          <select
            value={founderId}
            onChange={(e) => setFounderId(e.target.value)}
            className="h-9 rounded-lg bg-zinc-900 border border-zinc-700 px-2 text-sm text-foreground"
            aria-label="Founder to link"
          >
            <option value="">Pick a founder…</option>
            {unlinked.map((f) => (
              <option key={f.id} value={f.id}>#{f.founderNumber} {f.firstName} ({f.email})</option>
            ))}
          </select>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Email they sign in with"
            className="h-9 flex-1 min-w-[12rem] rounded-lg bg-zinc-900 border border-zinc-700 px-3 text-sm text-foreground"
            aria-label="NexGigs sign-in email"
          />
          <Button size="sm" onClick={link} disabled={!founderId || !email.trim() || working !== null}>
            {working === "link" ? <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : null}
            Link to account
          </Button>
        </div>
      )}

      {numbered.some((f) => f.linkedUserId) && (
        <ul className="divide-y divide-zinc-800 max-h-60 overflow-y-auto">
          {numbered.filter((f) => f.linkedUserId).map((f) => (
            <li key={f.id} className="py-2 flex items-center gap-3 text-sm">
              <span className="text-accent-ink font-bold w-10">#{f.founderNumber}</span>
              <span className="text-foreground">{f.firstName}</span>
              <span className="text-zinc-400">{f.perkPlan ? FOUNDER_PERK_PLAN_INFO[f.perkPlan].name : "No plan picked yet"}</span>
              <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setUnlinking(f)} disabled={working !== null}>
                {working === f.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : "Unlink"}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {notice && <p className="text-xs text-zinc-300" role="status">{notice}</p>}

      <ConfirmDialog
        open={unlinking !== null}
        title={unlinking ? `Unlink #${unlinking.founderNumber} ${unlinking.firstName}?` : "Unlink founder?"}
        description={unlinking && (
          <>
            This takes the badge and free plan off the linked account. If that account signs in with the email they
            used on /founders ({unlinking.email}), it links again by itself.
          </>
        )}
        confirmLabel="Unlink"
        confirmVariant="danger"
        busy={unlinking !== null && working === unlinking.id}
        onConfirm={() => { if (unlinking) void unlink(unlinking); }}
        onCancel={() => setUnlinking(null)}
      />
    </section>
  );
}
