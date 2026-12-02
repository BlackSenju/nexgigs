"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { keepAccount } from "@/lib/actions/account";

/** Undoes the deletion request. On success the action moves on to the account settings. */
export function KeepAccountButton() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function keep() {
    setBusy(true);
    setError(null);
    const result = await keepAccount();
    setBusy(false);
    setError(result.error);
  }

  return (
    <div className="flex flex-col gap-2">
      <Button loading={busy} onClick={() => void keep()}>Keep my account</Button>
      {error && <Notice tone="danger">{error}</Notice>}
    </div>
  );
}
