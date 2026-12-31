"use client";

import Link from "next/link";
import { useState } from "react";
import { Eye, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Notice } from "@/components/ui/notice";
import { adminRemoveJob } from "@/lib/actions/admin";
import { cn } from "@/lib/utils";

type Job = Record<string, unknown>;

const STATUS_COLORS: Record<string, string> = {
  open: "bg-green-900/30 text-green-400",
  hired: "bg-blue-900/30 text-blue-400",
  completed: "bg-zinc-800 text-zinc-400",
};

const payLabel = (job: Job) => (job.price ? `$${job.price}` : job.hourly_rate ? `$${job.hourly_rate}/hr` : "Open");

interface JobsTabProps {
  jobs: Job[];
  onRemoved: (jobId: string) => void;
}

/** Every recent gig, with a way to take one off the site. */
export function JobsTab({ jobs, onRemoved }: JobsTabProps) {
  const [removing, setRemoving] = useState<Job | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove(job: Job) {
    setBusy(true);
    setError(null);
    try {
      const result = await adminRemoveJob(job.id as string);
      if (result.error) setError(result.error);
      else onRemoved(job.id as string);
    } catch (err) {
      console.error("[admin] remove gig failed:", err);
      setError("We couldn't reach NexGigs. Refresh to see if the gig was removed.");
    } finally {
      setBusy(false);
      setRemoving(null);
    }
  }

  return (
    <div className="space-y-2">
      {error && <Notice tone="danger">{error}</Notice>}
      {jobs.map((job) => {
        const poster = job.poster as Record<string, string> | null;
        const status = job.status as string;
        return (
          <div key={job.id as string} className="flex items-center gap-3 p-3 rounded-xl bg-card border border-line">
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium text-foreground">{job.title as string}</span>
                <span className={cn("text-xs px-1.5 py-0.5 rounded", STATUS_COLORS[status] ?? "bg-zinc-800 text-zinc-500")}>
                  {status === "cancelled" ? "removed" : status}
                </span>
                {Boolean(job.is_urgent) && <span className="text-xs text-brand-red">Urgent</span>}
              </div>
              <div className="text-xs text-zinc-500">
                {job.category as string} &middot; {job.city as string}, {job.state as string} &middot;{" "}
                {poster ? `${poster.first_name} ${poster.last_initial}.` : "Unknown"} &middot;{" "}
                {Number(job.applications_count ?? 0)} apps &middot; {payLabel(job)}
              </div>
            </div>
            {status !== "cancelled" && (
              <div className="flex gap-1">
                <Link href={`/jobs/${job.id}`} aria-label={`View ${job.title}`}>
                  <Button variant="ghost" size="sm"><Eye aria-hidden="true" className="w-3.5 h-3.5" /></Button>
                </Link>
                <Button variant="ghost" size="sm" aria-label={`Remove ${job.title}`} onClick={() => setRemoving(job)}>
                  <Trash2 aria-hidden="true" className="w-3.5 h-3.5 text-brand-red" />
                </Button>
              </div>
            )}
          </div>
        );
      })}
      {jobs.length === 0 && <p className="text-sm text-zinc-500 text-center py-8">No jobs posted yet.</p>}
      <ConfirmDialog
        open={removing !== null}
        title="Remove this gig?"
        description={`"${removing?.title ?? ""}" comes off the site and its waiting applications are rejected. Hire, payment and review records are kept.`}
        confirmLabel="Remove gig"
        confirmVariant="danger"
        busy={busy}
        onConfirm={() => { if (removing) void remove(removing); }}
        onCancel={() => setRemoving(null)}
      />
    </div>
  );
}
