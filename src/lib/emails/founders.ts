/**
 * Emails for the Founding 100: the welcome after signing up, and the Google
 * Play invite once an admin has added their Google account to the test.
 * Founders don't have accounts yet, so the footer link stops these emails
 * instead of pointing at account settings.
 */

import { wrapEmail, button, escapeHtml, type EmailTemplate } from "./base";
import {
  FOUNDER_PERKS, LAUNCH_AREA_NAME, PLAY_OPT_IN_URL, PLAY_TESTER_GROUP_URL, type FounderDevice,
} from "@/lib/founders";
import { siteUrl } from "@/lib/site-url";

// The site that sent the email: nexgigs.com, or the preview on staging.
const BASE_URL = siteUrl();
const TEXT = "color:#a1a1aa;font-size:15px;line-height:1.6;margin:0 0 16px;";
const SMALL = "color:#71717a;font-size:13px;line-height:1.6;margin:16px 0 0;";
const LINK = "color:#FF4D00;text-decoration:underline;";

const leaveUrl = (token: string) => `${BASE_URL}/founders/leave?t=${encodeURIComponent(token)}`;
export const inviteUrl = (code: string) => `${BASE_URL}/founders?ref=${encodeURIComponent(code)}`;

export function founderWelcomeEmail(input: {
  firstName: string;
  standing: "founder" | "waitlist_full" | "waitlist_area";
  position: number;
  device: FounderDevice;
  referralCode: string;
  manageToken: string;
}): EmailTemplate {
  const name = escapeHtml(input.firstName || "there");
  const isFounder = input.standing === "founder";
  const subject = isFounder
    ? `You're NexGigs founder #${input.position}`
    : "You're on the NexGigs list";
  const preheader = isFounder
    ? "Your founding spot is saved. Here's what happens next."
    : "We'll email you when NexGigs opens near you.";
  const intro = isFounder
    ? `You're founding member <strong style="color:#ffffff;">#${input.position}</strong> in ${LAUNCH_AREA_NAME}. Your spot and your perks are saved.`
    : input.standing === "waitlist_full"
      ? `The founding spots in ${LAUNCH_AREA_NAME} are taken, so you're first in line after them.`
      : `We're starting in ${LAUNCH_AREA_NAME}. You're on the list for your area, and we'll email you when NexGigs opens there.`;
  const perks = isFounder
    ? `<ul style="${TEXT}padding-left:20px;">${FOUNDER_PERKS.map((p) => `<li>${escapeHtml(p)}</li>`).join("")}</ul>`
    : "";
  const android = input.device === "android" && input.standing !== "waitlist_area"
    ? `<p style="${TEXT}">You're on Android, so you'll get the app first. Get ready now: <a href="${PLAY_TESTER_GROUP_URL}" style="${LINK}">join the NexGigs testers group</a> with the Google account you use on Google Play (one tap, nothing to fill in). As soon as the test opens, we'll email you the link to install the app.</p>`
    : "";

  return {
    subject,
    preheader,
    html: wrapEmail(`
      <h1 style="color:#ffffff;font-size:22px;font-weight:900;margin:0 0 12px;">Welcome, ${name}</h1>
      <p style="${TEXT}">${intro}</p>
      ${perks}
      ${android}
      <p style="${TEXT}">Know someone in ${LAUNCH_AREA_NAME} who sells, makes or fixes things? Send them your link:</p>
      ${button("Share your invite link", inviteUrl(input.referralCode))}
      <p style="${SMALL}">Your link: ${escapeHtml(inviteUrl(input.referralCode))}</p>
    `, { preheader, unsubscribeUrl: leaveUrl(input.manageToken) }),
  };
}

export function founderPlayInviteEmail(input: { firstName: string; playEmail: string; manageToken: string }): EmailTemplate {
  const name = escapeHtml(input.firstName || "there");
  const preheader = "The NexGigs test on Google Play is open. Here's how to install it.";
  return {
    subject: "Your NexGigs Android app is ready",
    preheader,
    html: wrapEmail(`
      <h1 style="color:#ffffff;font-size:22px;font-weight:900;margin:0 0 12px;">You're in the Android test, ${name}</h1>
      <p style="${TEXT}">
        The NexGigs test on Google Play is open. On your Android phone, signed in to Google as
        <strong style="color:#ffffff;">${escapeHtml(input.playEmail)}</strong>:
      </p>
      <ol style="${TEXT}padding-left:20px;">
        <li><a href="${PLAY_TESTER_GROUP_URL}" style="${LINK}">Join the NexGigs testers group</a> (skip this if you already did).</li>
        <li>Open the link below and tap <strong style="color:#ffffff;">Become a tester</strong>.</li>
        <li>Tap the Google Play link on that page and install NexGigs.</li>
        <li>Keep it installed and open it a few times over the next two weeks.</li>
      </ol>
      ${button("Join the test on Google Play", PLAY_OPT_IN_URL)}
      <p style="${SMALL}">
        Step 4 matters: Google lets NexGigs go public only after testers have used it for 14 days.
        Found something broken or confusing? Reply to this email and tell us.
        If the link says the app isn't available, check you joined the group and are signed in to Google Play with the account above.
      </p>
    `, { preheader, unsubscribeUrl: leaveUrl(input.manageToken) }),
  };
}
