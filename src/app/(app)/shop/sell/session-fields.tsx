"use client";

import { ChoiceGroup, FormSection } from "./form-parts";
import {
  BILLING_INTERVALS, DURATION_OPTIONS, GROUP_SIZES, SESSION_FORMATS,
  type SellForm, type UpdateForm,
} from "./sell-config";

/** Format, length, group size and billing for services, experiences and subscriptions. */
export function SessionFields({ form, updateForm }: {
  form: SellForm;
  updateForm: UpdateForm;
}) {
  const isSubscription = form.listingType === "subscription";
  const meetsInPerson = form.sessionFormat === "in_person" || form.sessionFormat === "both";

  return (
    <FormSection
      title={isSubscription ? "Service details" : "Session details"}
      description="Put your schedule and anything else buyers should know in the description above."
    >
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
    </FormSection>
  );
}
