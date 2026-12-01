"use client";

import { Input } from "@/components/ui/input";
import { CheckboxField, ChoiceButton, ChoiceFieldset, ChoiceGroup, FormSection } from "./form-parts";
import {
  BILLING_INTERVALS, CANCELLATION_POLICIES, DURATION_OPTIONS, GROUP_SIZES, SESSION_FORMATS, WEEK_DAYS,
  splitList, type SellForm, type UpdateForm,
} from "./sell-config";

interface FieldsProps {
  form: SellForm;
  updateForm: UpdateForm;
}

/** Format, length, availability and cancellation for services, experiences and subscriptions. */
export function SessionFields({ form, updateForm }: FieldsProps) {
  const isSubscription = form.listingType === "subscription";
  const meetsInPerson = form.sessionFormat === "in_person" || form.sessionFormat === "both";
  const days = splitList(form.availableDays);

  return (
    <>
      <FormSection title={isSubscription ? "Service details" : "Session details"}>
        <ChoiceGroup
          label="How will you deliver this?"
          layout="columns"
          options={SESSION_FORMATS}
          value={form.sessionFormat}
          onChange={(value) => updateForm({ sessionFormat: value })}
          hint={meetsInPerson ? "For in-person sessions, buyers see the city on your profile." : undefined}
        />
        <ChoiceGroup
          label="Session duration"
          options={DURATION_OPTIONS}
          value={form.sessionDuration}
          onChange={(value) => updateForm({ sessionDuration: value })}
        />
        {form.listingType === "experience" && (
          <ChoiceGroup
            label="Max group size"
            options={GROUP_SIZES}
            value={form.groupMaxSize}
            onChange={(value) => updateForm({ groupMaxSize: value })}
          />
        )}
        {isSubscription && (
          <ChoiceGroup
            label="Billing frequency"
            layout="columns"
            options={BILLING_INTERVALS}
            value={form.recurringInterval}
            onChange={(value) => updateForm({ recurringInterval: value })}
          />
        )}
        {(form.listingType === "service" || isSubscription) && (
          <Input
            label="Sessions included"
            type="number"
            inputMode="numeric"
            value={form.sessionsIncluded}
            onChange={(e) => updateForm({ sessionsIncluded: e.target.value })}
            placeholder="e.g. 4 sessions per month"
          />
        )}
      </FormSection>

      <FormSection title="Availability and cancellation">
        <ChoiceFieldset label="Days you're available">
          {WEEK_DAYS.map((day) => {
            const selected = days.includes(day);
            return (
              <ChoiceButton
                key={day}
                selected={selected}
                onClick={() => {
                  const updated = selected ? days.filter((d) => d !== day) : [...days, day];
                  updateForm({ availableDays: updated.join(",") });
                }}
              >
                {day}
              </ChoiceButton>
            );
          })}
        </ChoiceFieldset>
        <Input
          label="Hours"
          value={form.availableHours}
          onChange={(e) => updateForm({ availableHours: e.target.value })}
          placeholder="e.g. 9am - 5pm"
        />
        <ChoiceGroup
          label="Cancellation policy"
          layout="columns"
          options={CANCELLATION_POLICIES}
          value={form.cancellationPolicy}
          onChange={(value) => updateForm({ cancellationPolicy: value })}
        />
        {isSubscription && (
          <>
            <Input
              label="Sessions per billing cycle"
              type="number"
              inputMode="numeric"
              value={form.sessionsPerCycle}
              onChange={(e) => updateForm({ sessionsPerCycle: e.target.value })}
              placeholder="e.g. 4 sessions per month"
            />
            <CheckboxField checked={form.trialSession} onChange={(checked) => updateForm({ trialSession: checked })}>
              Offer a free trial session
            </CheckboxField>
          </>
        )}
      </FormSection>
    </>
  );
}

/** When and where an experience happens. */
export function EventFields({ form, updateForm }: FieldsProps) {
  return (
    <FormSection title="Event details">
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label="Event date" type="date" value={form.eventDate} onChange={(e) => updateForm({ eventDate: e.target.value })} />
        <Input label="Event time" type="time" value={form.eventTime} onChange={(e) => updateForm({ eventTime: e.target.value })} />
      </div>
      <CheckboxField checked={form.isRecurringEvent} onChange={(checked) => updateForm({ isRecurringEvent: checked })}>
        This is a recurring event (for example, a weekly class)
      </CheckboxField>
      <Input
        label="Location"
        value={form.locationDetails}
        onChange={(e) => updateForm({ locationDetails: e.target.value })}
        placeholder="Address or 'Provided after booking'"
      />
      <Input
        label="What's included"
        value={form.materialsIncluded}
        onChange={(e) => updateForm({ materialsIncluded: e.target.value })}
        placeholder="e.g. All materials, snacks, equipment"
      />
      <Input
        label="Minimum attendees"
        type="number"
        inputMode="numeric"
        value={form.minAttendees}
        onChange={(e) => updateForm({ minAttendees: e.target.value })}
        placeholder="e.g. 3 (leave blank for no minimum)"
      />
    </FormSection>
  );
}
