"use client";

import { type ReactNode } from "react";
import { Zap } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { budgetLabel, locationLabel, startDateLabel, type GigForm } from "./form";
import { StepSection } from "./steps";

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-medium text-fg-subtle">{label}</dt>
      <dd className="mt-1 text-sm text-foreground">{children}</dd>
    </div>
  );
}

interface ReviewStepProps {
  form: GigForm;
  submitting: boolean;
  submitError: string | null;
  onSubmit: () => void;
  onBack: () => void;
}

/** The last step: everything the poster entered, read back before it goes live. */
export function ReviewStep({ form, submitting, submitError, onSubmit, onBack }: ReviewStepProps) {
  const teamSize = Number(form.teamSizeNeeded);

  return (
    <StepSection title="Review your gig" description="Check the details before you post.">
      <Card className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Badge>{form.category}</Badge>
          {form.isUrgent && (
            <Badge tone="accent"><Zap aria-hidden="true" className="h-3 w-3" /> Needed soon</Badge>
          )}
        </div>

        <div>
          <h3 className="text-lg font-semibold text-foreground">{form.title || "Untitled gig"}</h3>
          <p className="mt-2 whitespace-pre-line text-sm leading-6 text-fg-muted">
            {form.description || "No description"}
          </p>
        </div>

        <dl className="grid grid-cols-2 gap-x-6 gap-y-4 border-t border-line pt-4">
          <Fact label="Budget">
            <span className="text-base font-bold tabular-nums">{budgetLabel(form)}</span>
          </Fact>
          <Fact label="Gig type">{form.durationType}</Fact>
          <Fact label="Location">
            {locationLabel(form)}
            {form.isRemote && <span className="block text-fg-muted">Can be done remotely</span>}
          </Fact>
          {teamSize > 1 && <Fact label="People needed">{form.teamSizeNeeded}</Fact>}
          {form.startDate && <Fact label="Start date">{startDateLabel(form.startDate)}</Fact>}
        </dl>
      </Card>

      {submitError && <Notice tone="danger">{submitError}</Notice>}

      <div className="space-y-2">
        <Button type="button" size="lg" className="w-full" onClick={onSubmit} loading={submitting}>
          {submitting ? "Posting…" : "Post gig"}
        </Button>
        <Button type="button" variant="ghost" className="w-full" onClick={onBack} disabled={submitting}>
          Go back and edit
        </Button>
      </div>
    </StepSection>
  );
}
