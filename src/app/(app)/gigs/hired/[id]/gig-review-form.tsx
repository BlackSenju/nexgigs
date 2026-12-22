"use client";

// A review of the other side of a finished gig: three 1-5 star scores, would
// you hire (or work for) them again, and an optional note. Reviews stay hidden
// until both sides have written one, or 14 days after the job.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { TestimonialLink } from "@/components/testimonials/testimonial-link";
import { submitGigRating } from "@/lib/actions/gig-hire";
import { cn } from "@/lib/utils";

type Scores = { quality: number; punctuality: number; communication: number };

interface Props {
  hiredJobId: string;
  otherName: string;
  canWrite: boolean;
  existing: (Scores & { wouldHireAgain: boolean; review: string | null; visible: boolean }) | null;
}

const PARTS: { key: keyof Scores; label: string }[] = [
  { key: "quality", label: "Quality" },
  { key: "punctuality", label: "On time" },
  { key: "communication", label: "Communication" },
];

function StarPicker({ label, value, onChange }: { label: string; value: number; onChange?: (n: number) => void }) {
  return (
    <fieldset className="flex flex-wrap items-center gap-2">
      <legend className="w-32 text-sm text-fg-muted">{label}</legend>
      <div className="flex items-center gap-0.5" role={onChange ? "radiogroup" : undefined}
        aria-label={onChange ? undefined : `${value} out of 5 stars`}>
        {[1, 2, 3, 4, 5].map((n) => {
          const star = <Star aria-hidden="true" className={cn("h-5 w-5", n <= value ? "fill-current text-foreground" : "text-line-strong")} />;
          return onChange ? (
            <button key={n} type="button" role="radio" aria-checked={value === n}
              aria-label={`${label}: ${n} ${n === 1 ? "star" : "stars"}`} onClick={() => onChange(n)}
              className="rounded-full p-1 hover:bg-surface-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-foreground">
              {star}
            </button>
          ) : <span key={n} className="p-1">{star}</span>;
        })}
      </div>
    </fieldset>
  );
}

export function GigReviewForm({ hiredJobId, otherName, canWrite, existing }: Props) {
  const router = useRouter();
  const [busy, startTransition] = useTransition();
  const [scores, setScores] = useState<Scores>({ quality: 0, punctuality: 0, communication: 0 });
  const [again, setAgain] = useState(true);
  const [review, setReview] = useState("");
  const [feedback, setFeedback] = useState<{ tone: "success" | "danger"; text: string } | null>(null);

  if (existing) {
    return (
      <section aria-labelledby="gig-review" className="space-y-2 rounded-card border border-line bg-card p-4 shadow-card sm:p-5">
        <h2 id="gig-review" className="text-sm font-semibold">Your review of {otherName}</h2>
        {PARTS.map((p) => <StarPicker key={p.key} label={p.label} value={existing[p.key]} />)}
        <p className="text-sm text-fg-muted">{existing.wouldHireAgain ? "You'd work with them again." : "You wouldn't work with them again."}</p>
        {existing.review && <p className="break-words text-sm leading-6 text-fg-muted">{existing.review}</p>}
        <p className="text-xs text-fg-subtle">
          {existing.visible ? "Your review is public." : `Hidden until ${otherName} leaves theirs, or 14 days after the job.`}
        </p>
        <TestimonialLink />
      </section>
    );
  }
  if (!canWrite) return null;

  function save() {
    if (PARTS.some((p) => scores[p.key] < 1)) {
      setFeedback({ tone: "danger", text: "Give each part 1 to 5 stars." });
      return;
    }
    setFeedback(null);
    startTransition(async () => {
      const result = await submitGigRating({ hiredJobId, ...scores, wouldHireAgain: again, review });
      if (result.ok) {
        setFeedback({ tone: "success", text: result.visible ? "Thanks. Both reviews are now public." : `Thanks. It shows once ${otherName} reviews you too, or in 14 days.` });
        router.refresh();
      } else {
        setFeedback({ tone: "danger", text: result.error });
      }
    });
  }

  return (
    <section aria-labelledby="gig-review" className="space-y-3 rounded-card border border-line bg-card p-4 shadow-card sm:p-5">
      <h2 id="gig-review" className="text-sm font-semibold">How was working with {otherName}?</h2>
      <p className="text-xs text-fg-subtle">Neither of you sees the other&apos;s review until you&apos;ve both written one.</p>
      <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); save(); }}>
        {PARTS.map((p) => (
          <StarPicker key={p.key} label={p.label} value={scores[p.key]}
            onChange={(n) => setScores((s) => ({ ...s, [p.key]: n }))} />
        ))}
        <label className="flex items-center gap-2 text-sm text-foreground">
          <input type="checkbox" checked={again} onChange={(event) => setAgain(event.target.checked)} className="h-4 w-4" />
          I&apos;d work with {otherName} again
        </label>
        <Textarea label="Anything to add? (optional)" rows={3} maxLength={1000} value={review}
          onChange={(event) => setReview(event.target.value)} hint="Shown on their profile with your first name." />
        <Button type="submit" loading={busy} disabled={busy}>Post review</Button>
      </form>
      {feedback && <Notice tone={feedback.tone}>{feedback.text}</Notice>}
    </section>
  );
}
