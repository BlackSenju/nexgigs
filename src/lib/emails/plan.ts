/**
 * Emails about a paid plan's payment: one when it fails (with the date the
 * features pause), one when they pause. Both are about money already owed,
 * so they go even to members who turned marketing email off.
 */

import { wrapEmail, button, infoBox, escapeHtml, type EmailTemplate } from "./base";
import { PAYMENT_GRACE_DAYS, formatPlanDate, planName } from "@/lib/plan-billing";
import { siteUrl } from "@/lib/site-url";

// The site that sent the email: nexgigs.com, or the preview on staging.
const BASE_URL = siteUrl();
const TEXT = "color:#a1a1aa;font-size:15px;line-height:1.6;margin:0 0 16px;";
const HEADING = "color:#ffffff;font-size:22px;font-weight:900;margin:0 0 12px;";

export function planPaymentFailedEmail(input: { tier: string; until: string }): EmailTemplate {
  const plan = escapeHtml(planName(input.tier));
  const until = formatPlanDate(input.until);
  const preheader = `Fix it by ${until} and nothing changes.`;
  return {
    subject: "Your NexGigs payment didn't go through",
    preheader,
    html: wrapEmail(`
      <h1 style="${HEADING}">Your payment didn't go through</h1>
      <p style="${TEXT}">
        We couldn't charge your card for <strong style="color:#ffffff;">${plan}</strong>. Your plan stays on
        for ${PAYMENT_GRACE_DAYS} days so you have time to fix it.
      </p>
      ${infoBox("Fix it by", until)}
      <p style="${TEXT}">After that, your plan's features pause until the payment goes through.</p>
      ${button("Fix my payment", `${BASE_URL}/subscription`)}
    `, { preheader }),
  };
}

export function planPausedEmail(input: { tier: string }): EmailTemplate {
  const plan = escapeHtml(planName(input.tier));
  const preheader = "Pay what's due and your plan comes straight back.";
  return {
    subject: "Your NexGigs plan is paused",
    preheader,
    html: wrapEmail(`
      <h1 style="${HEADING}">Your plan is paused</h1>
      <p style="${TEXT}">
        We still couldn't charge your card for <strong style="color:#ffffff;">${plan}</strong>, so its features
        are paused. Your account, gigs and shop are still here. Once the payment goes through, your plan
        comes back.
      </p>
      ${button("Fix my payment", `${BASE_URL}/subscription`)}
      <p style="color:#71717a;font-size:13px;line-height:1.6;margin:16px 0 0;">
        Don't want the plan any more? You can cancel it on the same page.
      </p>
    `, { preheader }),
  };
}
