/**
 * Emails about deleting an account: one when it's asked for (with the date
 * and how to undo it), one when it's done. Both are about the account itself,
 * so they go even to members who turned marketing email off.
 */

import { wrapEmail, button, infoBox, escapeHtml, type EmailTemplate } from "./base";
import { DELETION_GRACE_DAYS, formatDeletionDate } from "@/lib/account-deletion";
import { siteUrl } from "@/lib/site-url";

// The site that sent the email: nexgigs.com, or the preview on staging.
const BASE_URL = siteUrl();
const TEXT = "color:#a1a1aa;font-size:15px;line-height:1.6;margin:0 0 16px;";

export function deletionRequestedEmail(input: { firstName: string; scheduledFor: string }): EmailTemplate {
  const name = escapeHtml(input.firstName || "there");
  const date = escapeHtml(formatDeletionDate(input.scheduledFor));
  const preheader = `Changed your mind? Sign in before ${formatDeletionDate(input.scheduledFor)} to keep it.`;
  return {
    subject: `Your NexGigs account will be deleted on ${formatDeletionDate(input.scheduledFor)}`,
    preheader,
    html: wrapEmail(`
      <h1 style="color:#ffffff;font-size:22px;font-weight:900;margin:0 0 12px;">We got your request, ${name}</h1>
      <p style="${TEXT}">
        Your NexGigs account is set to be deleted on <strong style="color:#ffffff;">${date}</strong>.
        Until then your profile, shop and gigs are hidden and your shop takes no new orders.
      </p>
      ${infoBox("Deletion date", formatDeletionDate(input.scheduledFor))}
      <p style="${TEXT}">
        Changed your mind? Sign in any time in the next ${DELETION_GRACE_DAYS} days and choose
        “Keep my account”. Everything comes back as it was.
      </p>
      ${button("Keep my account", `${BASE_URL}/login?redirect=/account/leaving`)}
      <p style="color:#71717a;font-size:13px;line-height:1.6;margin:16px 0 0;">
        After that date we erase your name, photos, profile, skills, shop and saved details.
        Order, payment and refund records, and reviews you wrote, are kept without your name,
        because tax and fraud rules require it. If you didn't ask for this, sign in and keep your
        account, then change your password.
      </p>
    `, { preheader }),
  };
}

export function accountErasedEmail(): EmailTemplate {
  const preheader = "Thanks for being part of NexGigs.";
  return {
    subject: "Your NexGigs account has been deleted",
    preheader,
    html: wrapEmail(`
      <h1 style="color:#ffffff;font-size:22px;font-weight:900;margin:0 0 12px;">Your account is deleted</h1>
      <p style="${TEXT}">
        As you asked, we've erased your NexGigs profile, photos, shop and saved details, and you can no
        longer sign in. Order, payment and refund records, and reviews you wrote, stay without your name,
        as the law requires.
      </p>
      <p style="${TEXT}">You're welcome back any time with a new account. Thanks for being part of NexGigs.</p>
    `, { preheader }),
  };
}
