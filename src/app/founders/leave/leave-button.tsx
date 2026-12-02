"use client";

import { useState } from "react";
import { CheckCircle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { leaveFounderEmails } from "@/lib/actions/founders";

export function LeaveButton({ token }: { token: string }) {
  const [state, setState] = useState<"idle" | "working" | "done">("idle");
  const [error, setError] = useState<string | null>(null);

  async function stop() {
    setState("working");
    setError(null);
    try {
      const result = await leaveFounderEmails(token);
      if (result.ok) {
        setState("done");
        return;
      }
      setError(result.error);
    } catch {
      setError("Couldn't reach NexGigs. Check your connection and try again.");
    }
    setState("idle");
  }

  if (state === "done") {
    return (
      <div className="space-y-2">
        <CheckCircle className="w-8 h-8 text-green-400 mx-auto" />
        <p className="text-sm text-zinc-300">Done. You won&apos;t get more founder emails.</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <Button onClick={stop} disabled={state === "working"} className="w-full">
        {state === "working" ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Stopping...</> : "Stop the emails"}
      </Button>
      {error && <p className="text-sm text-brand-red" role="alert">{error}</p>}
    </div>
  );
}
