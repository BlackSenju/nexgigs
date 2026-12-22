"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Avatar } from "@/components/ui/avatar";
import { Button, ButtonLink } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Select, Textarea } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { StarPicker } from "@/components/ui/stars";
import { removeTestimonial, submitTestimonial } from "@/lib/actions/testimonials";
import {
  displayName, QUOTE_MAX, QUOTE_MIN, ROLE_LABELS,
  type MyTestimonial, type TestimonialRole, type TestimonialStatus,
} from "@/lib/testimonials";

interface Props {
  mine: MyTestimonial;
  firstName: string;
  lastInitial: string | null;
  avatarUrl: string | null;
}

const STATUS: Record<TestimonialStatus, { tone: "info" | "success" | "warning"; text: string }> = {
  pending: { tone: "info", text: "Waiting for NexGigs to read it. It isn't public yet." },
  approved: { tone: "success", text: "Approved. It can show on the home and Business pages. If you change it, it comes down until we've read the new one." },
  declined: { tone: "warning", text: "We're not showing this one. You can change it and send it again." },
};

export function TestimonialForm({ mine, firstName, lastInitial, avatarUrl }: Props) {
  const router = useRouter();
  const saved = mine.testimonial;
  // A saved role still counts as long as their finished work does.
  const startRole = saved && mine.roles.includes(saved.role) ? saved.role : mine.roles[0];
  const workGone = saved !== null && !mine.roles.includes(saved.role);
  const [busy, startTransition] = useTransition();
  const [rating, setRating] = useState(saved?.rating ?? 0);
  const [quote, setQuote] = useState(saved?.quote ?? "");
  const [role, setRole] = useState<TestimonialRole | undefined>(startRole);
  const [showPhoto, setShowPhoto] = useState(saved?.showPhoto ?? false);
  const [removing, setRemoving] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: "success" | "danger"; text: string } | null>(null);

  function save() {
    if (!role) return;
    if (rating < 1) { setFeedback({ tone: "danger", text: "Pick from 1 to 5 stars." }); return; }
    if (quote.trim().length < QUOTE_MIN) {
      setFeedback({ tone: "danger", text: `Write at least ${QUOTE_MIN} characters.` });
      return;
    }
    setFeedback(null);
    startTransition(async () => {
      const result = await submitTestimonial({ rating, quote, role, showPhoto: showPhoto && Boolean(avatarUrl) });
      setFeedback(result.ok
        ? { tone: "success", text: "Thanks. We'll read it before it shows anywhere." }
        : { tone: "danger", text: result.error });
      if (result.ok) router.refresh();
    });
  }

  function remove() {
    startTransition(async () => {
      const result = await removeTestimonial();
      setRemoving(false);
      if (!result.ok) { setFeedback({ tone: "danger", text: result.error }); return; }
      setRating(0);
      setQuote("");
      setShowPhoto(false);
      setFeedback({ tone: "success", text: "Your testimonial is gone." });
      router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      {saved && (workGone ? (
        <Notice tone="warning">
          This one isn&apos;t showing: the gigs or orders you finished as a {ROLE_LABELS[saved.role].toLowerCase()} were refunded or disputed.
        </Notice>
      ) : <Notice tone={STATUS[saved.status].tone}>{STATUS[saved.status].text}</Notice>)}

      {role ? (
        <form className="space-y-5 rounded-card border border-line bg-card p-4 shadow-card sm:p-5"
          onSubmit={(event) => { event.preventDefault(); save(); }}>
          <StarPicker value={rating} onChange={setRating} legend="How would you rate NexGigs?" />
          <Textarea label="What would you tell someone about NexGigs?" rows={4} maxLength={QUOTE_MAX}
            value={quote} onChange={(event) => setQuote(event.target.value)}
            hint={`${quote.length} of ${QUOTE_MAX} characters. Leave out phone numbers, emails and other people's names.`} />
          {mine.roles.length > 1 && (
            <Select label="Show me as a" value={role} onChange={(event) => setRole(event.target.value as TestimonialRole)}
              hint="From the gigs and orders you've finished.">
              {mine.roles.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
            </Select>
          )}
          {avatarUrl && (
            <label className="flex items-start gap-2 text-sm text-foreground">
              <input type="checkbox" checked={showPhoto} onChange={(event) => setShowPhoto(event.target.checked)} className="mt-0.5 h-4 w-4 shrink-0" />
              Show my profile photo with it. If you change your photo later, it comes off until you tick this again.
            </label>
          )}
          <div className="flex items-center gap-3 rounded-card border border-line bg-surface-raised p-3">
            <Avatar src={showPhoto ? avatarUrl : null} firstName={firstName} lastInitial={lastInitial ?? undefined} size="sm" />
            <p className="min-w-0 text-sm text-fg-muted">
              If we approve it, anyone can read it, signed{" "}
              <strong className="font-medium text-foreground">{displayName(firstName, lastInitial)}, {ROLE_LABELS[role]}</strong>.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" loading={busy && !removing} disabled={busy}>{saved ? "Send the new version" : "Send for approval"}</Button>
            {saved && <Button type="button" variant="ghost" disabled={busy} onClick={() => setRemoving(true)}>Remove it</Button>}
          </div>
        </form>
      ) : saved ? (
        <Button variant="outline" disabled={busy} onClick={() => setRemoving(true)}>Remove my testimonial</Button>
      ) : (
        <div className="space-y-4 rounded-card border border-line bg-card p-6 text-sm text-fg-muted">
          <p>You can share one once you&apos;ve finished a gig or a shop order, whether you did the work, hired, sold or bought.</p>
          <div className="flex flex-wrap gap-2">
            <ButtonLink href="/jobs" variant="outline" size="sm">Browse gigs</ButtonLink>
            <ButtonLink href="/shop" variant="outline" size="sm">Browse the shop</ButtonLink>
          </div>
        </div>
      )}

      <div aria-live="polite">{feedback && <Notice tone={feedback.tone}>{feedback.text}</Notice>}</div>

      <ConfirmDialog
        open={removing}
        title="Remove your testimonial?"
        description="It comes off NexGigs right away. You can write a new one later."
        confirmLabel="Remove it"
        confirmVariant="danger"
        busy={busy}
        onConfirm={remove}
        onCancel={() => setRemoving(false)}
      />
    </div>
  );
}
