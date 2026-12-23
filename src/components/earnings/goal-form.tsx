"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { saveEarningsGoals } from "@/lib/actions/earnings-goals";
import { MAX_GOAL, PERIODS, readGoals, type EarningsGoals, type Period } from "@/lib/earnings-goals";

const LABELS: Record<Period, string> = { daily: "Each day ($)", weekly: "Each week ($)", monthly: "Each month ($)" };

interface GoalFormProps {
  goals: EarningsGoals;
  onSaved: (goals: EarningsGoals) => void;
  onCancel: () => void;
}

/** Pro and Elite members set their own goals here. */
export function GoalForm({ goals, onSaved, onCancel }: GoalFormProps) {
  const [values, setValues] = useState<Record<Period, string>>({
    daily: String(goals.daily), weekly: String(goals.weekly), monthly: String(goals.monthly),
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const read = readGoals(values);
    if ("error" in read) { setError(read.error); return; }
    setSaving(true);
    setError(null);
    try {
      const result = await saveEarningsGoals(read.goals);
      if (result.ok) onSaved(result.goals);
      else setError(result.error);
    } catch {
      setError("We couldn't save your goals. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-3">
      <div className="grid grid-cols-3 gap-2">
        {PERIODS.map((period) => (
          <Input
            key={period}
            label={LABELS[period]}
            type="number"
            inputMode="numeric"
            min={1}
            max={MAX_GOAL}
            step={1}
            value={values[period]}
            onChange={(e) => setValues({ ...values, [period]: e.target.value })}
          />
        ))}
      </div>
      {error && <Notice tone="danger">{error}</Notice>}
      <div className="flex gap-2">
        <Button type="submit" size="sm" loading={saving}>Save goals</Button>
        <Button type="button" size="sm" variant="ghost" disabled={saving} onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}
