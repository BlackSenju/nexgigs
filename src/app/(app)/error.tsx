"use client";

import { useEffect } from "react";
import { RotateCw } from "lucide-react";
import { Button, ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";

/**
 * Shown when a page in the app throws. The visitor gets a plain message and a
 * way forward; the error itself goes to the console and server logs only.
 */
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error("Page failed to render", error.digest ?? error.name);
  }, [error]);

  return (
    <EmptyState
      headingLevel="h2"
      title="Something went wrong on our side"
      description="This page didn't load. Your account and any orders are unaffected. Try again, and if it keeps happening, tell us what you were doing."
      action={(
        <>
          <Button onClick={reset}><RotateCw aria-hidden="true" className="h-4 w-4" /> Try again</Button>
          <ButtonLink href="/support" variant="outline">Contact support</ButtonLink>
        </>
      )}
      className="py-24"
    />
  );
}
