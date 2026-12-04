"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Copy, Loader2, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { adminMarkAddedToPlay, getAdminFounders, type AdminFounder } from "@/lib/actions/admin-founders";
import { FounderLinkPanel } from "./founder-link-panel";
import { FounderSourcesPanel } from "./founder-sources-panel";
import { FOUNDER_LIMIT, OFFER_LABELS, PLAY_MARK_LIMIT, PLAY_TESTERS_NEEDED } from "@/lib/founders";

const OFFER_SHORT = { sell: "Sells", services: "Services", both: "Both" } as const;

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="p-4 rounded-xl bg-card border border-zinc-800">
      <p className="text-xs text-zinc-500">{label}</p>
      <p className="mt-1 text-xl font-black text-foreground">{value}</p>
      {hint && <p className="mt-1 text-[11px] text-zinc-500">{hint}</p>}
    </div>
  );
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function FoundersTab() {
  const [founders, setFounders] = useState<AdminFounder[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [working, setWorking] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    const result = await getAdminFounders();
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setError(null);
    setFounders(result.founders);
    // Preselect a batch the server will accept in one press.
    setSelected(new Set(result.founders.filter((f) => f.device === "android" && !f.playAddedAt).slice(0, PLAY_MARK_LIMIT).map((f) => f.id)));
  }, []);

  useEffect(() => { load(); }, [load]);

  const numbers = useMemo(() => {
    const list = founders ?? [];
    const inArea = list.filter((f) => f.inLaunchArea);
    return {
      founders: Math.min(inArea.length, FOUNDER_LIMIT),
      waitlist: list.length - Math.min(inArea.length, FOUNDER_LIMIT),
      android: list.filter((f) => f.device === "android").length,
      added: list.filter((f) => f.playAddedAt).length,
      waiting: list.filter((f) => f.device === "android" && !f.playAddedAt),
    };
  }, [founders]);

  if (error) return <p className="text-sm text-brand-red">{error}</p>;
  if (!founders) return <div className="py-10 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-zinc-500" /></div>;

  const picked = numbers.waiting.filter((f) => selected.has(f.id));

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function copyPlayEmails() {
    const ok = await copyText(picked.map((f) => f.playEmail ?? f.email).join(", "));
    setNotice(ok ? `Copied ${picked.length} Google account${picked.length === 1 ? "" : "s"}. Paste them into the Play Console tester list.` : "Couldn't copy. Select the emails in the list instead.");
  }

  async function markAdded() {
    setWorking(true);
    setNotice(null);
    const result = await adminMarkAddedToPlay(picked.map((f) => f.id));
    setWorking(false);
    if (!result.ok) {
      setNotice(result.error);
      return;
    }
    setNotice(`Marked ${result.marked} as added and emailed ${result.emailed} the Google Play link.`
      + (result.failed > 0 ? ` ${result.failed} email${result.failed === 1 ? "" : "s"} didn't send; they're still in the list to try again.` : ""));
    await load();
  }

  async function copyAllEmails() {
    const emails = founders!.filter((f) => !f.unsubscribed).map((f) => f.email);
    const ok = await copyText(emails.join(", "));
    setNotice(ok ? `Copied ${emails.length} emails (people who stopped our emails are left out).` : "Couldn't copy.");
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Stat label="Founders" value={`${numbers.founders} / ${FOUNDER_LIMIT}`} hint="Milwaukee area" />
        <Stat label="Waitlist" value={String(numbers.waitlist)} hint="Outside the area, or after 100" />
        <Stat label="On Android" value={String(numbers.android)} />
        <Stat label="Play testers added" value={`${numbers.added} / ${PLAY_TESTERS_NEEDED}`} hint="Google needs 12 for 14 days" />
      </div>

      <section className="p-4 rounded-xl bg-card border border-brand-orange/30 space-y-3">
        <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
          <Smartphone className="w-4 h-4 text-accent-ink" />
          Add Android founders to the Google Play test ({numbers.waiting.length} waiting)
        </h3>
        <ol className="text-xs text-zinc-400 list-decimal pl-5 space-y-1">
          <li>Usually nothing to paste: the Alpha test lets in anyone in the nexgigs-testers Google Group, and the welcome email asks Android founders to join it. Only if someone can&apos;t join the group, press <strong className="text-zinc-200">Copy Google accounts</strong> and paste into the Play Console email list (Test and release → Testing → Closed testing → Testers) as a backup.</li>
          <li>Once the test is live, press <strong className="text-zinc-200">Mark added and email them</strong>. Each one gets the join-the-group step, the opt-in link and install steps.</li>
        </ol>
        {numbers.waiting.length === 0 ? (
          <p className="text-xs text-zinc-500">Everyone on Android has been added.</p>
        ) : (
          <>
            <ul className="divide-y divide-zinc-800 max-h-72 overflow-y-auto">
              {numbers.waiting.map((f) => (
                <li key={f.id} className="py-2 flex items-center gap-3 text-sm">
                  <input type="checkbox" checked={selected.has(f.id)} onChange={() => toggle(f.id)} className="accent-brand-orange" aria-label={`Select ${f.firstName}`} />
                  <span className="text-foreground">{f.firstName}</span>
                  <span className="text-zinc-400 truncate select-all">{f.playEmail ?? f.email}</span>
                  {f.unsubscribed && <span className="ml-auto text-[10px] text-zinc-500">stopped emails</span>}
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={copyPlayEmails} disabled={picked.length === 0}>
                <Copy className="w-3.5 h-3.5 mr-1.5" />Copy Google accounts ({picked.length})
              </Button>
              <Button size="sm" onClick={markAdded} disabled={picked.length === 0 || picked.length > PLAY_MARK_LIMIT || working}>
                {working ? <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : null}
                Mark added and email them
              </Button>
            </div>
          </>
        )}
        {picked.length > PLAY_MARK_LIMIT && <p className="text-xs text-brand-red">Pick up to {PLAY_MARK_LIMIT} at a time.</p>}
        {notice && <p className="text-xs text-zinc-300" role="status">{notice}</p>}
      </section>

      <FounderSourcesPanel founders={founders} />

      <FounderLinkPanel founders={founders} onChanged={load} />

      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-foreground">Everyone ({founders.length})</h3>
          <Button size="sm" variant="ghost" onClick={copyAllEmails} disabled={founders.length === 0}>
            <Copy className="w-3.5 h-3.5 mr-1.5" />Copy emails
          </Button>
        </div>
        {founders.length === 0 ? (
          <p className="text-xs text-zinc-500">No sign-ups yet. Share nexgigs.com/founders.</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-zinc-800">
            <table className="w-full text-xs">
              <thead className="bg-card text-zinc-500 text-left">
                <tr>
                  <th className="px-3 py-2">#</th><th className="px-3 py-2">Name</th><th className="px-3 py-2">Email</th><th className="px-3 py-2">Zip</th>
                  <th className="px-3 py-2">Does</th><th className="px-3 py-2">Phone</th><th className="px-3 py-2">From</th><th className="px-3 py-2">Invited</th><th className="px-3 py-2">Joined</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800">
                {founders.map((f) => (
                  <tr key={f.id} className={cn(f.unsubscribed && "opacity-50")}>
                    <td className="px-3 py-2 text-zinc-400" title={f.linkedUserId ? "Badge on their account" : undefined}>
                      {f.founderNumber ?? "–"}{f.linkedUserId ? " ✓" : ""}
                    </td>
                    <td className="px-3 py-2 text-foreground">
                      {f.firstName}
                      {f.businessName && <span className="block text-zinc-500">{f.businessName}</span>}
                      {f.instagram && <a href={`https://instagram.com/${f.instagram}`} target="_blank" rel="noopener noreferrer" className="block text-accent-ink">@{f.instagram}</a>}
                    </td>
                    <td className="px-3 py-2 text-zinc-300">{f.email}</td>
                    <td className={cn("px-3 py-2", f.inLaunchArea ? "text-zinc-300" : "text-zinc-500")}>{f.zipCode}</td>
                    <td className="px-3 py-2 text-zinc-300" title={OFFER_LABELS[f.offers]}>{OFFER_SHORT[f.offers]}</td>
                    <td className="px-3 py-2 text-zinc-300">{f.device}{f.playAddedAt ? " · on Play" : ""}</td>
                    <td className="px-3 py-2 text-zinc-300">{f.source ?? "–"}</td>
                    <td className="px-3 py-2 text-zinc-300">{f.referrals}</td>
                    <td className="px-3 py-2 text-zinc-500">{new Date(f.createdAt).toLocaleDateString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
