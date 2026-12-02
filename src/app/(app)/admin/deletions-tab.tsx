"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Loader2, RotateCcw, Search, Trash2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  adminCancelDeletion, adminFindMember, adminRetryCleanup, adminStartDeletion, getAdminDeletionQueue,
  type AdminDeletionRow, type AdminMemberMatch,
} from "@/lib/actions/admin-deletions";
import {
  CLEANUP_STEP_LABELS, DELETION_GRACE_DAYS, describeBlocker, formatDeletionDate, type Blocker,
} from "@/lib/account-deletion";

const CARD = "rounded-xl border border-line bg-card p-4";
const INPUT = "mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-foreground";

/**
 * Admin queue for account deletions: start one for a member who emailed
 * support, cancel one on their behalf, and retry clean-up the daily job
 * couldn't finish.
 */
export function DeletionsTab() {
  const [rows, setRows] = useState<AdminDeletionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Bumped when a deletion is cancelled, so a "will be deleted" message above doesn't outlive it.
  const [cancels, setCancels] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    const result = await getAdminDeletionQueue();
    setRows(result.rows);
    setError(result.error ?? null);
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const waiting = rows.filter((r) => r.state === "waiting");
  const cleanup = rows.filter((r) => r.state === "cleanup");

  return (
    <div className="space-y-6">
      <FindMember onStarted={load} cancels={cancels} />

      {loading && <Loader2 className="mx-auto my-8 h-5 w-5 animate-spin text-zinc-500" aria-label="Loading deletions" />}
      {!loading && error && <p className="text-sm text-brand-red">{error}</p>}
      {!loading && !error && (
        <>
          <section aria-labelledby="deletions-cleanup" className="space-y-3">
            <h2 id="deletions-cleanup" className="text-sm font-bold text-foreground">Needs clean-up ({cleanup.length})</h2>
            {cleanup.length === 0
              ? <p className="text-sm text-zinc-500">Every erased account finished cleanly.</p>
              : cleanup.map((row) => <CleanupCard key={row.id} row={row} onChanged={load} />)}
          </section>
          <section aria-labelledby="deletions-waiting" className="space-y-3">
            <h2 id="deletions-waiting" className="text-sm font-bold text-foreground">In the {DELETION_GRACE_DAYS} days ({waiting.length})</h2>
            {waiting.length === 0
              ? <p className="text-sm text-zinc-500">Nobody is waiting to be deleted.</p>
              : waiting.map((row) => <WaitingCard key={row.id} row={row} onChanged={async () => { setCancels((n) => n + 1); await load(); }} />)}
          </section>
        </>
      )}
    </div>
  );
}

function BlockerList({ blockers, label }: { blockers: Blocker[]; label: string }) {
  if (blockers.length === 0) return null;
  return (
    <div className="mt-2">
      <p className="text-xs font-semibold text-zinc-400">{label}</p>
      <ul className="mt-1 space-y-1">
        {blockers.map((b) => (
          <li key={`${b.kind}-${b.id}`} className="text-xs text-zinc-300">· {describeBlocker(b).text}</li>
        ))}
      </ul>
    </div>
  );
}

function FindMember({ onStarted, cancels }: { onStarted: () => Promise<void>; cancels: number }) {
  const [email, setEmail] = useState("");
  const [match, setMatch] = useState<AdminMemberMatch | null | undefined>(undefined);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<"find" | "start" | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => { setDone(null); }, [cancels]);

  async function find(event: React.FormEvent) {
    event.preventDefault();
    setBusy("find");
    setError(null);
    setDone(null);
    const result = await adminFindMember(email);
    setBusy(null);
    if (!result.ok) { setError(result.error); setMatch(undefined); return; }
    setMatch(result.member);
    setNote("");
  }

  async function start() {
    if (!match) return;
    setBusy("start");
    setError(null);
    const result = await adminStartDeletion({ userId: match.id, note });
    setBusy(null);
    setConfirming(false);
    if (!result.ok) { setError(result.error); return; }
    setDone(`${match.name}'s account will be deleted on ${formatDeletionDate(result.scheduledFor)}. They've been emailed the date.`);
    setMatch(undefined);
    setEmail("");
    await onStarted();
  }

  const canStart = match && !match.deletionScheduledFor && !match.erasedAt && match.blockers.length === 0;

  return (
    <section className={CARD} aria-labelledby="deletions-find">
      <h2 id="deletions-find" className="flex items-center gap-2 text-sm font-bold text-foreground">
        <Trash2 className="h-4 w-4 text-accent-ink" aria-hidden="true" /> Delete an account for a member
      </h2>
      <p className="mt-1 text-xs text-zinc-400">
        For members who can&apos;t sign in and emailed support. Only act on a request sent from the address on the
        account; if it came from anywhere else, ask them to write from that address.
      </p>
      <form onSubmit={(e) => void find(e)} className="mt-3 flex flex-wrap items-end gap-2">
        <label className="min-w-[16rem] flex-1 text-xs text-zinc-500">
          Email they sign in with
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={INPUT} autoComplete="off" />
        </label>
        <Button type="submit" size="sm" variant="outline" disabled={busy !== null || !email.trim()}>
          {busy === "find" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" aria-hidden="true" />} Find
        </Button>
      </form>

      {match === null && <p className="mt-3 text-sm text-zinc-400">No member signs in with that address.</p>}
      {match && (
        <div className="mt-3 rounded-lg border border-line-strong bg-surface-raised p-3 text-sm">
          <p className="font-semibold text-foreground">{match.name} <span className="font-normal text-zinc-400">· {match.email}</span></p>
          {match.erasedAt && <p className="mt-1 text-zinc-400">Already deleted on {formatDeletionDate(match.erasedAt)}.</p>}
          {match.deletionScheduledFor && !match.erasedAt && (
            <p className="mt-1 text-zinc-400">Already set to be deleted on {formatDeletionDate(match.deletionScheduledFor)}. Cancel it below if they changed their mind.</p>
          )}
          {match.suspended && <p className="mt-1 text-xs text-accent-ink">Suspended. Deleting still works, and their reports and moderation records are kept.</p>}
          <BlockerList blockers={match.blockers} label="Has to be finished first:" />
          {canStart && (
            <div className="mt-3 space-y-2">
              <label className="block text-xs text-zinc-500">
                How the request reached us (kept with the deletion, not sent to the member)
                <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} className={INPUT}
                  placeholder="Emailed support from the account's address on Dec 1" />
              </label>
              <Button size="sm" variant="danger" disabled={busy !== null || note.trim().length < 5} onClick={() => setConfirming(true)}>
                Start the {DELETION_GRACE_DAYS} days
              </Button>
            </div>
          )}
        </div>
      )}
      {done && <p role="status" className="mt-3 text-sm text-green-400">{done}</p>}
      {error && <p role="alert" className="mt-3 text-sm text-brand-red">{error}</p>}

      <ConfirmDialog
        open={confirming}
        title={`Delete ${match?.name ?? "this member"}'s account?`}
        description={`Their profile, listings and shop are hidden straight away and everything is erased in ${DELETION_GRACE_DAYS} days. We email them the date; they can keep the account by signing in before then, or you can cancel it here.`}
        confirmLabel={`Start the ${DELETION_GRACE_DAYS} days`}
        confirmVariant="danger"
        busy={busy === "start"}
        onConfirm={() => void start()}
        onCancel={() => setConfirming(false)}
      />
    </section>
  );
}

function WaitingCard({ row, onChanged }: { row: AdminDeletionRow; onChanged: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function cancel() {
    setBusy(true);
    setError(null);
    const result = await adminCancelDeletion(row.id);
    setBusy(false);
    setConfirming(false);
    if (!result.ok) { setError(result.error); return; }
    await onChanged();
  }

  return (
    <article className={CARD}>
      <p className="text-sm font-semibold text-foreground">{row.name} <span className="font-normal text-zinc-400">· {row.email ?? "no email"}</span></p>
      <dl className="mt-2 grid gap-1 text-xs sm:grid-cols-[8rem_1fr]">
        <dt className="text-zinc-500">Deleted on</dt>
        <dd className="text-zinc-200">{row.scheduledFor ? formatDeletionDate(row.scheduledFor) : "—"}</dd>
        <dt className="text-zinc-500">Asked</dt>
        <dd className="text-zinc-200">
          {row.requestedByAdmin ? `By ${row.requestedByName} for the member` : "By the member"}
          {row.requestedAt && `, ${formatDeletionDate(row.requestedAt)}`}
        </dd>
        {row.note && (<><dt className="text-zinc-500">Note</dt><dd className="whitespace-pre-wrap text-zinc-300">{row.note}</dd></>)}
        {row.postponedCount > 0 && (
          <><dt className="text-zinc-500">Postponed</dt><dd className="text-accent-ink">{row.postponedCount} {row.postponedCount === 1 ? "time" : "times"}: something was still open</dd></>
        )}
      </dl>
      <BlockerList blockers={row.blockers} label="Open now (the erase waits for these):" />
      {row.blockers.length === 0 && <BlockerList blockers={row.openItems} label="Open when it was last postponed:" />}
      <Button size="sm" variant="outline" className="mt-3" disabled={busy} onClick={() => setConfirming(true)}>
        <Undo2 className="h-3.5 w-3.5" aria-hidden="true" /> Cancel deletion
      </Button>
      {error && <p role="alert" className="mt-2 text-sm text-brand-red">{error}</p>}
      <ConfirmDialog
        open={confirming}
        title={`Keep ${row.name}'s account?`}
        description="Everything comes back as it was, including a shop the deletion closed. Let the member know by replying to their email."
        confirmLabel="Keep the account"
        busy={busy}
        onConfirm={() => void cancel()}
        onCancel={() => setConfirming(false)}
      />
    </article>
  );
}

function CleanupCard({ row, onChanged }: { row: AdminDeletionRow; onChanged: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function retry() {
    setBusy(true);
    setError(null);
    setMessage(null);
    const result = await adminRetryCleanup(row.id);
    setBusy(false);
    if (!result.ok) { setError(result.error); return; }
    if (result.stillFailing.length > 0) {
      setMessage(`Still failing: ${result.stillFailing.map((s) => CLEANUP_STEP_LABELS[s] ?? s).join("; ")}. Details are in the server logs.`);
    }
    await onChanged();
  }

  return (
    <article className={CARD}>
      <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
        <AlertTriangle className="h-4 w-4 text-accent-ink" aria-hidden="true" />
        Erased {row.erasedAt ? formatDeletionDate(row.erasedAt) : ""} <span className="font-mono text-xs font-normal text-zinc-500">{row.id}</span>
      </p>
      <ul className="mt-2 space-y-1">
        {row.problems.map((p) => <li key={p} className="text-xs text-zinc-300">· {CLEANUP_STEP_LABELS[p] ?? p}</li>)}
      </ul>
      <Button size="sm" variant="outline" className="mt-3" disabled={busy} onClick={() => void retry()}>
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />} Retry clean-up
      </Button>
      {message && <p className="mt-2 text-xs text-zinc-400">{message}</p>}
      {error && <p role="alert" className="mt-2 text-sm text-brand-red">{error}</p>}
    </article>
  );
}
