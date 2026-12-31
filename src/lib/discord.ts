import { adminAlertsMuted } from "@/lib/admin-alerts";

type DiscordEmbedColor = number;

const COLORS = {
  green: 0x22c55e,    // signups, completions
  orange: 0xff4d00,   // NexGigs brand — jobs, activity
  red: 0xff1a1a,      // alerts, ghost reports, security
  blue: 0x3b82f6,     // messages, info
  gold: 0xfbbf24,     // payments, earnings
  purple: 0xa855f7,   // milestones
  white: 0xffffff,    // general
} as const;

interface DiscordEmbed {
  title: string;
  description?: string;
  color: DiscordEmbedColor;
  fields?: Array<{ name: string; value: string; inline?: boolean }>;
  footer?: { text: string };
  timestamp?: string;
}

type NotificationEvent =
  | "new_signup"
  | "new_login"
  | "job_posted"
  | "job_applied"
  | "job_completed"
  | "payment_received"
  | "payment_released"
  | "rating_submitted"
  | "ghost_report"
  | "ghost_wall_added"
  | "guild_created"
  | "shop_item_listed"
  | "shop_order"
  | "mfa_enabled"
  | "identity_verified"
  | "background_checked"
  | "subscription_upgraded"
  | "dispute_opened"
  | "storefront_published"
  | "feature_request"
  | "testimonial"
  | "support_ticket"
  | "security_alert";

function getEmbedForEvent(
  event: NotificationEvent,
  data: Record<string, string | number | boolean>
): DiscordEmbed {
  const timestamp = new Date().toISOString();

  switch (event) {
    case "new_signup":
      return {
        title: "New User Signed Up",
        description: `**${data.name}** joined NexGigs as a **${data.accountType}**`,
        color: COLORS.green,
        fields: [
          { name: "City", value: String(data.city), inline: true },
          { name: "State", value: String(data.state), inline: true },
        ],
        footer: { text: "NexGigs Signups" },
        timestamp,
      };

    case "new_login":
      return {
        title: "User Login",
        description: `**${data.name}** logged in`,
        color: COLORS.blue,
        footer: { text: "NexGigs Auth" },
        timestamp,
      };

    case "job_posted":
      return {
        title: "New Job Posted",
        description: `**${data.title}**`,
        color: COLORS.orange,
        fields: [
          { name: "Category", value: String(data.category), inline: true },
          { name: "Budget", value: `$${data.price}`, inline: true },
          { name: "Location", value: `${data.city}, ${data.state}`, inline: true },
          { name: "Posted by", value: String(data.poster), inline: true },
        ],
        footer: { text: "NexGigs Jobs" },
        timestamp,
      };

    case "job_applied":
      return {
        title: "New Job Application",
        description: `**${data.gigger}** applied to **${data.jobTitle}**`,
        color: COLORS.orange,
        fields: [
          { name: "Bid", value: `$${data.bidAmount}`, inline: true },
        ],
        footer: { text: "NexGigs Applications" },
        timestamp,
      };

    case "job_completed":
      return {
        title: "Job Completed",
        description: `**${data.jobTitle}** was completed`,
        color: COLORS.green,
        fields: [
          { name: "Gigger", value: String(data.gigger), inline: true },
          { name: "Amount", value: `$${data.amount}`, inline: true },
        ],
        footer: { text: "NexGigs Completions" },
        timestamp,
      };

    case "payment_received":
      return {
        title: "Payment Received",
        description: `$${data.amount} payment authorized`,
        color: COLORS.gold,
        fields: [
          { name: "Job", value: String(data.jobTitle), inline: true },
          { name: "Poster", value: String(data.poster), inline: true },
        ],
        footer: { text: "NexGigs Payments" },
        timestamp,
      };

    case "payment_released":
      return {
        title: "Payment Released",
        description: `$${data.amount} released to **${data.gigger}**`,
        color: COLORS.gold,
        fields: [
          { name: "Platform Fee", value: `$${data.platformFee}`, inline: true },
        ],
        footer: { text: "NexGigs Payments" },
        timestamp,
      };

    case "ghost_report":
      return {
        title: "Ghost Report Filed",
        description: `**${data.reportedUser}** was reported for ghosting`,
        color: COLORS.red,
        fields: [
          { name: "Type", value: String(data.ghostType), inline: true },
          { name: "Reporter", value: String(data.reporter), inline: true },
          { name: "Total Reports", value: String(data.totalReports), inline: true },
        ],
        footer: { text: "NexGigs Trust & Safety" },
        timestamp,
      };

    case "ghost_wall_added":
      return {
        title: "User Added to Ghost Wall",
        description: `**${data.name}** has been added to the Ghost Wall of Shame`,
        color: COLORS.red,
        fields: [
          { name: "Reports (90 days)", value: String(data.reportCount), inline: true },
        ],
        footer: { text: "NexGigs Ghost Wall" },
        timestamp,
      };

    case "subscription_upgraded":
      return {
        title: "Subscription Upgrade",
        description: `**${data.name}** upgraded to **${data.tier}**`,
        color: COLORS.purple,
        fields: [
          { name: "Monthly", value: `$${data.price}/mo`, inline: true },
        ],
        footer: { text: "NexGigs Revenue" },
        timestamp,
      };

    case "security_alert":
      return {
        title: "Security Alert",
        description: String(data.message),
        color: COLORS.red,
        fields: [
          { name: "IP", value: String(data.ip || "unknown"), inline: true },
          { name: "User", value: String(data.user || "unknown"), inline: true },
        ],
        footer: { text: "NexGigs Security" },
        timestamp,
      };

    case "storefront_published":
      return {
        title: "Storefront Published",
        description: `New seller storefront went live: \`${data.slug}\``,
        color: COLORS.green,
        fields: [
          { name: "Industry", value: String(data.industry ?? "—"), inline: true },
          { name: "User", value: String(data.user ?? "unknown"), inline: true },
        ],
        footer: { text: "NexGigs Storefronts" },
        timestamp,
      };

    case "feature_request":
      // No contact details here; the email to ADMIN_EMAIL and the admin Features tab have them.
      return {
        title: "Get featured: new request",
        description: `**${data.business}** asked to be featured in Behind the Business`,
        color: COLORS.orange,
        fields: [
          { name: "Zip", value: String(data.zip ?? "—"), inline: true },
          { name: "Area", value: String(data.area ?? "—"), inline: true },
          { name: "From", value: String(data.source ?? "no code"), inline: true },
        ],
        footer: { text: "NexGigs Behind the Business" },
        timestamp,
      };

    case "testimonial":
      return {
        title: "New testimonial to approve",
        description: "Read it in admin, under Testimonials. It isn't public until you approve it.",
        color: COLORS.orange,
        fields: [
          { name: "Stars", value: String(data.stars ?? "—"), inline: true },
          { name: "Role", value: String(data.role ?? "—"), inline: true },
        ],
        footer: { text: "NexGigs Testimonials" },
        timestamp,
      };

    case "support_ticket":
      // No names or words here; the email to ADMIN_EMAIL and the admin Support tab have them.
      return {
        title: "New support ticket",
        description: "Answer it in admin, under Support.",
        color: COLORS.orange,
        fields: [
          { name: "Priority", value: String(data.priority), inline: true },
          { name: "Category", value: String(data.category), inline: true },
        ],
        footer: { text: "NexGigs Support" },
        timestamp,
      };

    default:
      return {
        title: String(event),
        description: JSON.stringify(data),
        color: COLORS.white,
        timestamp,
      };
  }
}

type WebhookChannel = "signups" | "jobs" | "payments" | "security";

const EVENT_CHANNEL_MAP: Record<NotificationEvent, WebhookChannel> = {
  new_signup: "signups",
  new_login: "signups",
  job_posted: "jobs",
  job_applied: "jobs",
  job_completed: "jobs",
  payment_received: "payments",
  payment_released: "payments",
  rating_submitted: "jobs",
  ghost_report: "security",
  ghost_wall_added: "security",
  guild_created: "jobs",
  shop_item_listed: "jobs",
  shop_order: "payments",
  mfa_enabled: "security",
  identity_verified: "signups",
  background_checked: "signups",
  subscription_upgraded: "payments",
  dispute_opened: "security",
  storefront_published: "signups",
  feature_request: "signups",
  testimonial: "signups",
  support_ticket: "security",
  security_alert: "security",
};

const CHANNEL_SETTING: Record<WebhookChannel, string> = {
  signups: "DISCORD_WEBHOOK_SIGNUPS",
  jobs: "DISCORD_WEBHOOK_JOBS",
  payments: "DISCORD_WEBHOOK_PAYMENTS",
  security: "DISCORD_WEBHOOK_SECURITY",
};
const GENERAL_SETTING = "DISCORD_WEBHOOK_URL";

/** How long to wait for Discord, so a slow answer never holds up what the member is doing. */
const TIMEOUT_MS = 5000;
/** Discord refuses a whole message when a field is empty or longer than this. */
const MAX_FIELD = 1024;

/** The channel's own webhook, or the general one, and the name of the setting it came from. */
function getWebhook(channel: WebhookChannel): { url: string; setting: string } | null {
  for (const setting of [CHANNEL_SETTING[channel], GENERAL_SETTING]) {
    const url = process.env[setting];
    if (url) return { url, setting };
  }
  return null;
}

const withFilledFields = (embed: DiscordEmbed): DiscordEmbed => ({
  ...embed,
  fields: embed.fields?.map((field) => ({ ...field, value: field.value.trim().slice(0, MAX_FIELD) || "—" })),
});

/** Why Discord refused, and what to do about it. Never includes the webhook address, which is a secret. */
async function refusalReason(response: Response, setting: string): Promise<string> {
  if (response.status === 401 || response.status === 404) {
    return `Discord no longer accepts the webhook in ${setting} (${response.status}). `
      + `Create a new webhook in Discord, save it as ${setting} in Vercel, and redeploy.`;
  }
  const body = await response.text().catch(() => "");
  return `Discord answered ${response.status} to the webhook in ${setting}: ${body.slice(0, 200)}`;
}

/**
 * Posts one alert, and throws when it doesn't arrive. For notifyAdmin, which
 * reports each channel's result. Everything else uses notifyDiscord.
 */
export async function postToDiscord(
  event: NotificationEvent,
  data: Record<string, string | number | boolean>
): Promise<void> {
  const channel = EVENT_CHANNEL_MAP[event] || "security";
  if (adminAlertsMuted()) {
    console.info(`[discord] ADMIN_ALERTS=off, not posting "${event}" to #${channel}`);
    return;
  }
  const webhook = getWebhook(channel);
  if (!webhook) {
    throw new Error(
      `No Discord webhook configured for channel "${channel}". Set ${CHANNEL_SETTING[channel]} or ${GENERAL_SETTING}.`
    );
  }

  let response: Response;
  try {
    response = await fetch(webhook.url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "NexGigs", embeds: [withFilledFields(getEmbedForEvent(event, data))] }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    // The original message can contain the address, so only its kind is kept.
    throw new Error(`Discord couldn't be reached with the webhook in ${webhook.setting} (${error instanceof Error ? error.name : "unknown error"})`);
  }
  if (!response.ok) throw new Error(await refusalReason(response, webhook.setting));
}

/**
 * Posts one alert. Never throws: an alert that doesn't arrive is logged, and
 * the sign-in, payment or webhook that sent it carries on.
 */
export async function notifyDiscord(
  event: NotificationEvent,
  data: Record<string, string | number | boolean>
): Promise<void> {
  try {
    await postToDiscord(event, data);
  } catch (error) {
    console.error(`[discord] alert "${event}" was NOT delivered. ${error instanceof Error ? error.message : "Unknown error"}`);
  }
}
