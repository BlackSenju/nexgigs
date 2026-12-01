"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PageContainer } from "@/components/ui/page-header";
import { createJob } from "@/lib/actions/jobs";
import { cn } from "@/lib/utils";
import { INITIAL_FORM, STEPS, type GigForm } from "./form";
import { GigPosted } from "./posted";
import { ReviewStep } from "./review-step";
import { CategoryStep, DetailsStep, LocationStep, PricingStep } from "./steps";

const BACK_LINK =
  "mb-4 inline-flex min-h-9 items-center gap-1.5 rounded text-sm font-medium text-fg-muted transition-colors hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50";

// `createJob` answers with a short reason that is already a plain sentence
// (moderation, or a generic "couldn't save"). The one internal reason is reworded.
const SUBMIT_FALLBACK = "We couldn't post your gig. Check your connection and try again.";
const SUBMIT_MESSAGES: Record<string, string> = {
  "Not authenticated": "Sign in to post a gig.",
};

export default function PostJobPage() {
  const [step, setStep] = useState(0);
  const [submitted, setSubmitted] = useState(false);
  const [createdJobId, setCreatedJobId] = useState<string | null>(null);
  const [form, setForm] = useState<GigForm>(INITIAL_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const stepRef = useRef<HTMLDivElement>(null);
  const shownStep = useRef(step);

  // Moving between steps puts focus on the new step's heading, so keyboard and
  // screen-reader users land at the top of it rather than on a button that is gone.
  useEffect(() => {
    if (shownStep.current === step) return;
    shownStep.current = step;
    stepRef.current?.querySelector<HTMLElement>("h2")?.focus();
  }, [step]);

  // Merges into the latest state, so two updates in one event (picking a city
  // suggestion sets the city, then the state) both land.
  function updateForm(updates: Partial<GigForm>) {
    setForm((current) => ({ ...current, ...updates }));
  }

  function nextStep() {
    if (step < STEPS.length - 1) setStep(step + 1);
  }

  function prevStep() {
    if (step > 0) setStep(step - 1);
  }

  async function handleSubmit() {
    setSubmitting(true);
    setSubmitError(null);

    try {
      const result = await createJob({
        title: form.title,
        description: form.description,
        category: form.category,
        jobType: form.jobType,
        durationType: form.durationType,
        pricingType: form.pricingType,
        price: form.price ? Number(form.price) : undefined,
        priceMin: form.priceMin ? Number(form.priceMin) : undefined,
        priceMax: form.priceMax ? Number(form.priceMax) : undefined,
        hourlyRate: form.hourlyRate ? Number(form.hourlyRate) : undefined,
        city: form.city,
        state: form.state,
        zipCode: form.zipCode,
        neighborhood: form.neighborhood || undefined,
        isRemote: form.isRemote,
        isUrgent: form.isUrgent,
        requiresLicense: form.requiresLicense,
        teamSizeNeeded: Number(form.teamSizeNeeded) || 1,
        startDate: form.startDate || undefined,
      });

      if (result.error) {
        setSubmitError(SUBMIT_MESSAGES[result.error] ?? result.error);
        setSubmitting(false);
        return;
      }

      if (result.job?.id) setCreatedJobId(result.job.id);
      setSubmitted(true);
      setSubmitting(false);
    } catch (error) {
      console.error("[post-gig] submit failed:", error);
      setSubmitError(SUBMIT_FALLBACK);
      setSubmitting(false);
    }
  }

  if (submitted) return <GigPosted jobId={createdJobId} />;

  const stepProps = { form, updateForm, onContinue: nextStep };

  return (
    <PageContainer width="narrow">
      {step > 0 ? (
        <button type="button" onClick={prevStep} disabled={submitting} className={BACK_LINK}>
          <ArrowLeft aria-hidden="true" className="h-4 w-4" /> Back
        </button>
      ) : (
        <Link href="/jobs" className={BACK_LINK}>
          <ArrowLeft aria-hidden="true" className="h-4 w-4" /> Back to gigs
        </Link>
      )}

      <header className="mb-8">
        <h1 className="page-title">Post a gig</h1>
        <p className="mt-2 text-sm text-fg-muted">
          Step {step + 1} of {STEPS.length}: {STEPS[step]}
        </p>
        <div aria-hidden="true" className="mt-4 flex gap-1.5">
          {STEPS.map((name, i) => (
            <span
              key={name}
              className={cn("h-1 flex-1 rounded-full transition-colors", i <= step ? "bg-foreground" : "bg-line-strong")}
            />
          ))}
        </div>
      </header>

      <div ref={stepRef}>
        {step === 0 && <CategoryStep {...stepProps} />}
        {step === 1 && <DetailsStep {...stepProps} />}
        {step === 2 && <LocationStep {...stepProps} />}
        {step === 3 && <PricingStep {...stepProps} />}
        {step === 4 && (
          <ReviewStep
            form={form}
            submitting={submitting}
            submitError={submitError}
            onSubmit={handleSubmit}
            onBack={prevStep}
          />
        )}
      </div>
    </PageContainer>
  );
}
