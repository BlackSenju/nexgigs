"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Loader2, Store, Trash2 } from "lucide-react";
import { BackButton } from "@/components/ui/back-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { PageHeader } from "@/components/ui/page-header";
import { getAccountStatus, requestAccountDeletion, setShopClosed, type AccountStatus } from "@/lib/actions/account";
import { DELETE_CONFIRM_WORD, DELETION_GRACE_DAYS, describeBlocker, formatDeletionDate } from "@/lib/account-deletion";

const CARD = "rounded-card border border-line bg-card p-4";

/** Close or reopen your shop, and delete your account. */
export default function AccountSettingsPage() {
  return (
    <div className="mx-auto max-w-2xl px-4 py-4">
      <BackButton fallbackHref="/settings" />
      <PageHeader title="Account and data" description="Close your shop for a while, or delete your NexGigs account." />
      <Suspense fallback={<Loader2 className="mx-auto my-10 h-5 w-5 animate-spin text-fg-muted" aria-label="Loading" />}>
        <AccountSettings />
      </Suspense>
    </div>
  );
}

function AccountSettings() {
  const kept = useSearchParams().get("kept") === "1";
  const [status, setStatus] = useState<AccountStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void getAccountStatus().then((result) => {
      if (result.ok) setStatus(result.status);
      else setError(result.error);
    });
  }, []);

  if (error && !status) return <Notice tone="danger">{error}</Notice>;
  if (!status) return <Loader2 className="mx-auto my-10 h-5 w-5 animate-spin text-fg-muted" aria-label="Loading" />;

  return (
    <div className="space-y-4">
      {kept && <Notice tone="success">Your account is staying. Everything is back as it was.</Notice>}
      {status.hasShop && (
        <CloseShopCard
          closedAt={status.shopClosedAt}
          onChange={(closedAt) => setStatus({ ...status, shopClosedAt: closedAt })}
        />
      )}
      <DeleteAccountCard status={status} />
      <p className="text-center text-xs text-fg-muted">
        <Link href="/account/delete" className="underline hover:text-foreground">How account deletion works</Link>
      </p>
    </div>
  );
}

function CloseShopCard({ closedAt, onChange }: { closedAt: string | null; onChange: (closedAt: string | null) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const closed = closedAt !== null;

  async function toggle() {
    setBusy(true);
    setError(null);
    const result = await setShopClosed(!closed);
    setBusy(false);
    if (!result.ok) { setError(result.error); return; }
    onChange(result.closedAt);
  }

  return (
    <section className={CARD} aria-labelledby="close-shop-title">
      <h2 id="close-shop-title" className="flex items-center gap-2 text-sm font-bold text-foreground">
        <Store className="h-4 w-4 text-brand-orange" aria-hidden="true" /> {closed ? "Your shop is closed" : "Close your shop"}
      </h2>
      <p className="mt-2 text-sm text-fg-muted">
        {closed
          ? `Closed since ${formatDeletionDate(closedAt)}. Your shop page says it's closed and nobody can order. Your reviews and listings are kept for when you reopen.`
          : "Taking a break? Closing stops new orders right away and takes your listings out of search. Your shop page stays up saying it's closed, your reviews are kept, and you can reopen any time. Orders already placed carry on as usual."}
      </p>
      {error && <Notice tone="danger" className="mt-3">{error}</Notice>}
      <Button variant={closed ? "primary" : "outline"} size="sm" className="mt-3" loading={busy} onClick={() => void toggle()}>
        {closed ? "Reopen my shop" : "Close my shop"}
      </Button>
    </section>
  );
}

function DeleteAccountCard({ status }: { status: AccountStatus }) {
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const blocked = status.blockers.length > 0;

  async function submit() {
    setBusy(true);
    setError(null);
    // On success this signs out and moves to the deletion page, so it only returns on failure.
    const result = await requestAccountDeletion(typed);
    setBusy(false);
    setError(result.error);
  }

  return (
    <section className={CARD} aria-labelledby="delete-account-title">
      <h2 id="delete-account-title" className="flex items-center gap-2 text-sm font-bold text-foreground">
        <Trash2 className="h-4 w-4 text-danger" aria-hidden="true" /> Delete your account
      </h2>
      <p className="mt-2 text-sm text-fg-muted">
        Your profile, shop and gigs are hidden straight away, and everything is erased after {DELETION_GRACE_DAYS} days.
        Change your mind before then by signing back in. Order and payment records, and reviews you wrote, are
        kept without your name, because tax and fraud rules require it.
      </p>

      {blocked ? (
        <div className="mt-3">
          <p className="text-sm font-semibold text-foreground">Finish these first:</p>
          <ul className="mt-2 space-y-2">
            {status.blockers.map((blocker) => {
              const { text, href } = describeBlocker(blocker);
              return (
                <li key={`${blocker.kind}-${blocker.id}`} className="rounded-lg border border-line-strong bg-surface-raised p-3 text-sm text-fg-muted">
                  {text}{" "}
                  {href && <Link href={href} className="font-semibold text-brand-orange hover:underline">Open</Link>}
                </li>
              );
            })}
          </ul>
        </div>
      ) : !confirming ? (
        <Button variant="danger" size="sm" className="mt-3" onClick={() => setConfirming(true)}>
          Delete my account
        </Button>
      ) : (
        <form
          className="mt-3 space-y-3"
          onSubmit={(event) => { event.preventDefault(); void submit(); }}
        >
          <Input
            label={`Type ${DELETE_CONFIRM_WORD} to confirm`}
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            autoComplete="off"
            autoCapitalize="characters"
            hint="You'll be signed out on every device, and we'll email you the date."
            error={error ?? undefined}
          />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="danger" size="sm" loading={busy}
              disabled={typed.trim().toUpperCase() !== DELETE_CONFIRM_WORD}>
              Delete my account in {DELETION_GRACE_DAYS} days
            </Button>
            <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => { setConfirming(false); setTyped(""); setError(null); }}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}
