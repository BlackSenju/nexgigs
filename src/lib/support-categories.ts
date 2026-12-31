/** What a support ticket can be about. The form offers these, and the server accepts nothing else. */
export const SUPPORT_CATEGORIES = [
  { value: "general", label: "General" },
  { value: "payment", label: "Payment" },
  { value: "account", label: "Account" },
  { value: "technical", label: "Technical" },
  { value: "report_user", label: "Report User" },
  { value: "other", label: "Other" },
] as const;

export const isSupportCategory = (value: unknown): boolean =>
  SUPPORT_CATEGORIES.some((category) => category.value === value);
