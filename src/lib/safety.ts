// What members can report, and why. Shared by the report form and the server
// action; the database (nexgigs_report_submit, 20261209000000) checks the
// same lists.

export const REPORT_TARGETS = ["member", "listing", "storefront", "message", "gig", "order"] as const;
export type ReportTarget = (typeof REPORT_TARGETS)[number];

export const REPORT_REASONS = [
  { value: "scam", label: "Scam or fraud", hint: "Asked to pay outside NexGigs, fake listing, didn't deliver" },
  { value: "harassment", label: "Harassment or hate", hint: "Threats, insults, unwanted contact" },
  { value: "unsafe", label: "Safety concern", hint: "Someone could get hurt" },
  { value: "prohibited", label: "Not allowed on NexGigs", hint: "Counterfeit, weapons, drugs, adult content" },
  { value: "spam", label: "Spam", hint: "Repeated or unrelated messages and listings" },
  { value: "impersonation", label: "Pretending to be someone else", hint: "Fake name, stolen photos or business" },
  { value: "other", label: "Something else", hint: "Tell us what happened" },
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number]["value"];

export const REPORT_DETAILS_MAX = 1000;

/** What the report button calls the thing, in "Report this …". */
export const TARGET_NOUN: Record<ReportTarget, string> = {
  member: "member",
  listing: "listing",
  storefront: "shop",
  message: "message",
  gig: "gig",
  order: "order",
};

/**
 * "Block Test B?" for a dialog title. Names are shown as "Test B.", and a
 * question mark straight after the initial's period reads as a typo.
 */
export function askAbout(verb: string, name: string) {
  return `${verb} ${name.trim().replace(/\.$/, "")}?`;
}

/** What the database says to a suspended member; the server repeats it word for word. */
export const SUSPENDED_MESSAGE = "Your account is suspended. Contact support if you think this is a mistake.";
