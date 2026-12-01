import { CheckCircle2, Sparkles } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { PageContainer } from "@/components/ui/page-header";

/** Shown once the gig is saved. `jobId` is missing only if the server didn't send one back. */
export function GigPosted({ jobId }: { jobId: string | null }) {
  return (
    <PageContainer width="narrow">
      <div className="mx-auto flex max-w-md flex-col items-center py-10 text-center">
        <span className="grid h-14 w-14 place-items-center rounded-full border border-success/30 bg-success/10">
          <CheckCircle2 aria-hidden="true" className="h-6 w-6 text-success" />
        </span>
        <h1 className="page-title mt-6">Your gig is posted</h1>
        <p className="mt-2 text-sm leading-6 text-fg-muted">
          It&apos;s live. People in your area can now see it and apply.
        </p>
        <div className="mt-8 flex w-full flex-col gap-3">
          {jobId && (
            <ButtonLink href={`/jobs/${jobId}/instant-match`} size="lg" className="w-full">
              <Sparkles aria-hidden="true" className="h-4 w-4" /> Find someone now
            </ButtonLink>
          )}
          <ButtonLink href="/jobs" variant={jobId ? "outline" : "primary"} className="w-full">
            View gig feed
          </ButtonLink>
          <ButtonLink href="/gigs" variant="outline" className="w-full">
            Manage my gigs
          </ButtonLink>
        </div>
      </div>
    </PageContainer>
  );
}
