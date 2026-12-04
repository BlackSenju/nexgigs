"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { BackButton } from "@/components/ui/back-button";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Notice } from "@/components/ui/notice";
import { PageHeader } from "@/components/ui/page-header";
import { getBlockedMembers, unblockMember, type BlockedMember } from "@/lib/actions/safety";
import { askAbout } from "@/lib/safety";

const dateFormatter = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });

/** The members you've blocked, and a way to unblock them. */
export default function BlockedMembersPage() {
  const [members, setMembers] = useState<BlockedMember[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [unblocking, setUnblocking] = useState<BlockedMember | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void getBlockedMembers().then((result) => {
      setMembers(result.members);
      setError(result.error ?? null);
    });
  }, []);

  async function confirmUnblock() {
    if (!unblocking) return;
    setBusy(true);
    const result = await unblockMember(unblocking.id);
    setBusy(false);
    if (!result.ok) { setError(result.error); setUnblocking(null); return; }
    setError(null);
    setMembers((current) => (current ?? []).filter((m) => m.id !== unblocking.id));
    setUnblocking(null);
  }

  return (
    <div className="mx-auto max-w-2xl px-4 py-4">
      <BackButton fallbackHref="/settings" />
      <PageHeader
        title="Blocked members"
        description="You and the people here can't message or buy from each other, and you don't see each other's listings or shops. They aren't told."
      />

      {error && <Notice tone="danger" className="mb-4">{error}</Notice>}
      {members === null && !error && (
        <Loader2 className="mx-auto my-10 h-5 w-5 animate-spin text-fg-muted" aria-label="Loading" />
      )}
      {members?.length === 0 && (
        <p className="rounded-card border border-line bg-card p-6 text-center text-sm text-fg-muted">
          You haven&apos;t blocked anyone. You can block someone from their profile, a listing or a chat.
        </p>
      )}
      {members && members.length > 0 && (
        <ul className="divide-y divide-line rounded-card border border-line bg-card">
          {members.map((member) => (
            <li key={member.id} className="flex items-center gap-3 px-4 py-3">
              <Avatar src={member.avatarUrl} firstName={member.name} size="sm" />
              <div className="min-w-0 flex-1">
                <Link href={`/profile/${member.id}`} className="text-sm font-medium hover:underline">{member.name}</Link>
                <p className="text-xs text-fg-muted">Blocked {dateFormatter.format(new Date(member.blockedAt))}</p>
              </div>
              <Button size="sm" variant="outline" onClick={() => setUnblocking(member)}>Unblock</Button>
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={unblocking !== null}
        title={askAbout("Unblock", unblocking?.name ?? "this member")}
        description="You'll be able to message each other and buy from each other again, and see each other's listings."
        confirmLabel="Unblock"
        busy={busy}
        onConfirm={confirmUnblock}
        onCancel={() => setUnblocking(null)}
      />
    </div>
  );
}
