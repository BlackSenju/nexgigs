import Anthropic from "@anthropic-ai/sdk";

let _client: Anthropic | null = null;

function getClient(): Anthropic {
  if (!_client) {
    const key = process.env.ANTHROPIC_API_KEY;
    if (!key) throw new Error("ANTHROPIC_API_KEY not configured");
    _client = new Anthropic({ apiKey: key });
  }
  return _client;
}

// When a model is retired every call to it fails, so check the date for this one:
// https://platform.claude.com/docs/en/about-claude/model-deprecations
const AI_MODEL = "claude-sonnet-5-6";
// The model thinks before it answers and that counts toward this limit, so it
// is well above the length of any answer. Only what is used is billed.
const AI_MAX_TOKENS = 8000;

/** The text inside a ``` code fence, which the model sometimes puts around JSON. */
function withoutFence(text: string): string {
  return text.trim().replace(/^```(?:json|html)?\n?/, "").replace(/\n?```$/, "");
}

/** What one request to the model came back with, and what it cost in tokens. */
export interface AiAnswer {
  /** The answer without any code fence. Empty when the model wrote no text. */
  text: string;
  /** "end_turn" for a complete answer; anything else means it was cut short or declined. */
  stopReason: string | null;
  model: string;
  inputTokens: number;
  outputTokens: number;
}

/**
 * One request to the model, with the settings every NexGigs AI feature uses.
 * The content is text, or blocks when there is a photo to look at. It doesn't
 * judge the answer: callers that need the token counts decide what to do with
 * an early stop. Throws only when the request itself fails.
 */
export async function askAI(systemPrompt: string, content: string | Anthropic.ContentBlockParam[]): Promise<AiAnswer> {
  const response = await getClient().messages.create({
    model: AI_MODEL,
    max_tokens: AI_MAX_TOKENS,
    output_config: { effort: "low" },
    system: systemPrompt,
    messages: [{ role: "user", content }],
  });
  const text = response.content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("");
  return {
    text: text.trim() ? withoutFence(text) : "",
    stopReason: response.stop_reason,
    model: AI_MODEL,
    inputTokens: response.usage?.input_tokens ?? 0,
    outputTokens: response.usage?.output_tokens ?? 0,
  };
}

/**
 * Run a quick AI task: moderation, matching, suggestions, not deep reasoning.
 * Throws when there is no complete answer, so the caller can give the use back.
 */
async function quickAI(systemPrompt: string, userPrompt: string): Promise<string> {
  const answer = await askAI(systemPrompt, userPrompt);
  if (answer.stopReason !== "end_turn") {
    throw new Error(`AI stopped early: ${answer.stopReason}`);
  }
  if (!answer.text) throw new Error("AI answered with no text");
  return answer.text;
}

/** What the member has already been shown for this listing, so asking again gets something new. */
function alreadySeen(previous: string[] | undefined, instruction: string): string {
  if (!previous?.length) return "";
  const answers = previous.map((answer, i) => `--- Answer ${i + 1} ---\n${answer}`).join("\n");
  return `

They have already seen these answers and asked again, so they want something different:
${answers}
--- End ---
${instruction}`;
}

/** The JSON object in an AI answer. Throws when there isn't one, so the use is given back. */
function readObject(answer: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(answer);
    if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  } catch (error) {
    console.error("[ai] answer was not JSON:", error);
  }
  throw new Error("AI answer couldn't be read");
}

const filled = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";

const comparable = (text: string) => text.trim().toLowerCase().replace(/\s+/g, " ");

export class RepeatedAnswer extends Error {}

/**
 * AI Job Matching — find the best jobs for a gigger based on their skills and location.
 */
export async function matchJobsForUser(input: {
  skills: string[];
  city: string;
  state: string;
  pastCategories: string[];
}): Promise<string[]> {
  if (input.skills.length === 0) return [];

  const result = await quickAI(
    "You are a job matching engine for NexGigs, a hyperlocal gig marketplace. Return ONLY a JSON array of category names that best match the user's skills. No explanation, just the JSON array.",
    `User skills: ${input.skills.join(", ")}
City: ${input.city}, ${input.state}
Past work categories: ${input.pastCategories.join(", ") || "none"}

Available categories: Home & Yard, Personal Errands, Creative & Digital, Events, Food & Cooking, Tech Help, Auto & Vehicle, Hair & Beauty, Fitness & Wellness, Transportation, Tutoring, Trades (Licensed)

Return the top 3-5 matching categories as a JSON array.`
  );

  try {
    return JSON.parse(result);
  } catch {
    return [];
  }
}

/**
 * Tips on what to add to a listing. Advice only: writing the new text is professionalRewrite's job.
 */
export async function improveJobDescription(input: {
  title: string;
  description: string;
  category: string;
  price?: number;
  previous?: string[];
}): Promise<{ suggestions: string[] }> {
  const answer = readObject(await quickAI(
    `You help people write listings on NexGigs, a local gig marketplace. Return ONLY valid JSON, no markdown, no backticks. Format: {"suggestions": ["tip1", "tip2", "tip3"]}

- Tips must fit this one listing: name the detail that is missing and why it matters for this kind of work. Skip advice that would fit any listing.
- Give advice, not a rewritten listing. Keep each tip to one or two short sentences.
- Never make up statistics or facts about the work.
- Don't mention payment methods.`,
    `Category: ${input.category}
Title: ${input.title}
Description: ${input.description}
${input.price ? `Budget: $${input.price}` : "Budget, place and start date are asked for separately, so don't give tips about them."}

Give 3-4 specific, actionable tips to improve this listing.${alreadySeen(input.previous, "Give only tips that make points not covered above.")}`
  ));

  const tips = Array.isArray(answer.suggestions) ? answer.suggestions.filter(filled) : [];
  if (tips.length === 0) throw new Error("AI answer couldn't be read");
  const seen = new Set(input.previous?.flatMap((text) => text.split("\n").map(comparable)));
  const suggestions = tips.filter((tip) => {
    const key = comparable(tip);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (!suggestions.length) throw new RepeatedAnswer();
  return { suggestions };
}

/**
 * AI Content Moderation — analyze content for policy violations.
 * Returns a safety score and any flagged issues.
 */
export async function aiModerateContent(input: {
  content: string;
  contentType: "job" | "message" | "shop_item" | "review";
}): Promise<{
  safe: boolean;
  score: number;
  issues: string[];
}> {
  const result = await quickAI(
    `You are a content moderator for NexGigs, a gig economy marketplace. Analyze content for safety. Return ONLY JSON: {"safe": true/false, "score": 0-100 (100=completely safe), "issues": ["issue1"]}

Flag: scams, illegal activity, discrimination, harassment, off-platform payment requests, fake listings, adult content, personal info sharing (phone/email in messages).
Do NOT flag: normal job descriptions, pricing discussions, professional services.`,
    `Content type: ${input.contentType}
Content: "${input.content}"

Rate this content's safety and flag any issues.`
  );

  try {
    return JSON.parse(result);
  } catch {
    return { safe: true, score: 80, issues: [] };
  }
}

/**
 * AI Digital Product Review — check if a shop item is legitimate.
 */
export async function reviewDigitalProduct(input: {
  title: string;
  description: string;
  price: number;
  category: string;
}): Promise<{
  approved: boolean;
  concerns: string[];
  priceFeedback?: string;
}> {
  const result = await quickAI(
    `You are a product reviewer for NexGigs marketplace. Review digital product listings for legitimacy. Return JSON only: {"approved": true/false, "concerns": ["concern1"], "priceFeedback": "optional pricing advice"}

Reject: pirated content, resold free resources, copyright violations, misleading descriptions, impossible claims.
Approve: original work, templates, guides, educational content, creative work, digital art.`,
    `Title: ${input.title}
Description: ${input.description}
Price: $${input.price}
Category: ${input.category}

Is this a legitimate product listing?`
  );

  try {
    return JSON.parse(result);
  } catch {
    return { approved: true, concerns: [] };
  }
}

/**
 * Professional rewrite — transforms a rough description into a polished, professional listing.
 * One-click improvement for both job postings and shop listings.
 */
export async function professionalRewrite(input: {
  title: string;
  description: string;
  category: string;
  type: "job" | "shop";
  price?: number;
  previous?: string[];
}): Promise<{
  rewrittenTitle: string;
  rewrittenDescription: string;
}> {
  const answer = readObject(await quickAI(
    `You are an expert copywriter. Your ONLY job is to rewrite listings for a gig economy marketplace called NexGigs. You MUST significantly improve the text — never return the same text the user gave you.

CRITICAL RULES:
1. You MUST return ONLY a valid JSON object. No markdown, no backticks, no explanation.
2. The JSON format is: {"rewrittenTitle": "improved title here", "rewrittenDescription": "improved description here"}
3. ALWAYS make the title catchier and more specific
4. ALWAYS expand and improve the description — add structure, clarity, and professionalism
5. Use bullet points with • for requirements or details
6. Fix ALL grammar, spelling, and punctuation
7. Make it sound professional but friendly and approachable
8. Keep the original meaning but make it MUCH better
9. If the description is short, expand it with helpful context, but never invent facts
10. NEVER return the original text unchanged
11. Open with what makes this listing different. No greeting, and no stock lines like "I'm looking for someone reliable" or "I look forward to hearing from you"
12. Let the work decide the layout. Don't use the same headings and lists every time
13. Don't mention payment methods`,
    `This is a ${input.type} listing in the "${input.category}" category.
${input.price ? `Budget: $${input.price}` : ""}

ORIGINAL TITLE: ${input.title}

ORIGINAL DESCRIPTION: ${input.description}

Now rewrite BOTH the title and description to be significantly better, more professional, and clearer. Return ONLY the JSON object.${alreadySeen(input.previous, "Use clearly different wording, another way to open and another structure. Keep every fact from the original and add none.")}`
  ));

  if (!filled(answer.rewrittenDescription)) throw new Error("AI answer couldn't be read");
  const next = comparable(answer.rewrittenDescription);
  if ([input.description, ...(input.previous ?? [])].some((text) => comparable(text) === next)) {
    throw new RepeatedAnswer();
  }
  return {
    rewrittenTitle: filled(answer.rewrittenTitle) ? answer.rewrittenTitle : input.title,
    rewrittenDescription: answer.rewrittenDescription,
  };
}

/**
 * AI Pricing Suggestion — suggest a price range and package tiers based on what the seller is offering.
 */
export async function suggestPricing(input: {
  title: string;
  description: string;
  category: string;
  listingType: string;
  sessionDuration?: string;
  sessionFormat?: string;
  recurringInterval?: string;
}): Promise<{
  suggestedPrice: number;
  priceRange: { low: number; high: number };
  reasoning: string;
  packages?: {
    basic: { price: number; description: string };
    standard: { price: number; description: string };
    premium: { price: number; description: string };
  };
  tips: string[];
  subscriptionSuggestion?: string;
}> {
  const result = await quickAI(
    `You are a pricing consultant for NexGigs, a hyperlocal gig marketplace in Milwaukee, WI. Help sellers price their listings competitively.

CRITICAL: Return ONLY valid JSON. No markdown, no backticks. Use this exact format:
{
  "suggestedPrice": 50,
  "priceRange": {"low": 30, "high": 80},
  "reasoning": "Brief explanation of why this price works",
  "packages": {
    "basic": {"price": 30, "description": "What basic includes"},
    "standard": {"price": 50, "description": "What standard includes"},
    "premium": {"price": 80, "description": "What premium includes"}
  },
  "tips": ["tip1", "tip2", "tip3"],
  "subscriptionSuggestion": "Optional: suggest if this could be recurring"
}

PRICING GUIDELINES:
- Tutoring: $25-60/hr depending on subject and level
- Personal training: $30-75/session
- Consulting/coaching: $50-150/hr
- Music lessons: $25-50/hr
- Photography: $100-300/session
- Web design: $200-2000/project
- Hair/beauty: $20-150/service
- Lawn care: $30-80/visit
- Handyman: $40-100/hr
- Digital products (templates, guides): $5-50
- Beat packs: $20-100
- Workshops: $25-75/person
- Meal prep: $50-150/week

For services: ALWAYS suggest package tiers and mention if it could work as a subscription.
For digital products: Suggest a single price, lower packages only if bundling makes sense.
For physical products: Price based on materials + labor + margin.`,
    `Listing type: ${input.listingType}
Category: ${input.category}
Title: ${input.title}
Description: ${input.description}
${input.sessionDuration ? `Session duration: ${input.sessionDuration} minutes` : ""}
${input.sessionFormat ? `Format: ${input.sessionFormat}` : ""}
${input.recurringInterval ? `Recurring: ${input.recurringInterval}` : ""}

Suggest competitive pricing for this listing. Include package tiers if it's a service, experience, or subscription. If this service could benefit from being offered as a subscription, mention it.`
  );

  try {
    let cleaned = result.trim();
    if (cleaned.startsWith("```")) {
      cleaned = cleaned.replace(/^```(?:json)?\n?/, "").replace(/\n?```$/, "");
    }
    return JSON.parse(cleaned);
  } catch {
    // Fallback pricing based on listing type
    const defaults: Record<string, number> = {
      digital: 15,
      product: 25,
      service: 50,
      experience: 40,
      subscription: 75,
    };
    const base = defaults[input.listingType] ?? 30;
    return {
      suggestedPrice: base,
      priceRange: { low: Math.round(base * 0.6), high: Math.round(base * 1.6) },
      reasoning: "Based on typical marketplace pricing for this category.",
      packages: {
        basic: { price: Math.round(base * 0.6), description: "Basic package" },
        standard: { price: base, description: "Standard package" },
        premium: { price: Math.round(base * 1.6), description: "Premium package with extras" },
      },
      tips: [
        "Research what others charge for similar services in your area",
        "Start slightly lower to build reviews, then raise your price",
        "Packages let buyers pick how much they want to spend",
      ],
    };
  }
}

/**
 * AI Conversation Assist — suggest professional reply drafts in the messaging system.
 * Elite tier only.
 */
export async function suggestReply(input: {
  conversationContext: string; // last 5-10 messages
  userRole: string; // "gigger" or "poster"
  jobTitle?: string;
}): Promise<{ suggestions: string[] }> {
  const result = await quickAI(
    `You are a professional communication assistant for NexGigs, a gig marketplace. Help the user craft professional, friendly replies.

RULES:
- Generate exactly 3 reply suggestions, from short to detailed
- Keep replies concise, professional, and friendly
- Match the tone of the conversation
- If discussing pricing, be fair but confident
- If scheduling, suggest specific times
- Never be passive-aggressive or overly formal
- Use natural language, not corporate-speak
- Return ONLY valid JSON: {"suggestions": ["reply1", "reply2", "reply3"]}`,
    `Conversation context (most recent messages):
${input.conversationContext}

The user is the ${input.userRole}.
${input.jobTitle ? `This is about the job: "${input.jobTitle}"` : ""}

Generate 3 professional reply suggestions.`
  );

  try {
    let cleaned = result.trim();
    if (cleaned.startsWith("\`\`\`")) {
      cleaned = cleaned.replace(/^\`\`\`(?:json)?\n?/, "").replace(/\n?\`\`\`$/, "");
    }
    return JSON.parse(cleaned);
  } catch {
    return {
      suggestions: [
        "Thanks for reaching out! I'd be happy to discuss this further.",
        "That sounds great. When would be a good time to connect?",
        "I appreciate the offer. Let me review and get back to you shortly.",
      ],
    };
  }
}

/**
 * AI Profile Builder — auto-generate a professional profile from minimal input.
 */
export async function buildProfile(input: {
  name: string;
  skills: string[];
  experience: string;
  city: string;
  isGigger: boolean;
  isPoster: boolean;
}): Promise<{
  bio: string;
  serviceDescription: string;
  suggestedHourlyRate: number;
  suggestedCategories: string[];
  profileTips: string[];
}> {
  const result = await quickAI(
    `You are a professional profile writer for NexGigs, a hyperlocal gig marketplace. Help users create compelling profiles that attract clients.

RULES:
- Write in first person as if the user wrote it
- Keep bio under 150 words, warm and professional
- Mention their city and skills naturally
- Include what makes them unique
- Service description should be specific about what they offer
- Suggest realistic hourly rates based on their skills and market
- Return ONLY valid JSON, no markdown

Return format:
{
  "bio": "First-person professional bio",
  "serviceDescription": "What I offer as a service",
  "suggestedHourlyRate": 45,
  "suggestedCategories": ["category1", "category2"],
  "profileTips": ["tip1", "tip2", "tip3"]
}`,
    `Name: ${input.name}
Skills: ${input.skills.join(", ")}
What they do: ${input.experience}
City: ${input.city}
Account type: ${input.isGigger ? "Gigger (earner)" : ""}${input.isPoster ? "Poster (hirer)" : ""}

Generate a professional NexGigs profile for this person.`
  );

  try {
    let cleaned = result.trim();
    if (cleaned.startsWith("```")) {
      cleaned = cleaned.replace(/^```(?:json)?\n?/, "").replace(/\n?```$/, "");
    }
    return JSON.parse(cleaned);
  } catch {
    return {
      bio: `Hey! I'm ${input.name} based in ${input.city}. I specialize in ${input.skills.slice(0, 3).join(", ")}. Let's work together!`,
      serviceDescription: `I offer professional ${input.skills[0] ?? "services"} in the ${input.city} area.`,
      suggestedHourlyRate: 35,
      suggestedCategories: [],
      profileTips: [
        "Add a professional photo to increase trust",
        "Upload portfolio examples of your work",
        "Set competitive pricing for your area",
      ],
    };
  }
}

/**
 * Generate a personalized weekly digest for a user.
 */
export async function generateWeeklyDigest(input: {
  userName: string;
  city: string;
  skills: string[];
  recentJobs: Array<{ title: string; category: string; price: number }>;
  stats: { gigsCompleted: number; earned: number };
}): Promise<string> {
  return await quickAI(
    `You are writing a friendly weekly email digest for NexGigs. Keep it short, encouraging, and actionable. Use the user's name. Highlight relevant jobs near them. Include their stats. End with a motivating call-to-action. Format as HTML for email. Keep it under 200 words.`,
    `User: ${input.userName}
City: ${input.city}
Skills: ${input.skills.join(", ") || "not set yet"}
Recent jobs in their area:
${input.recentJobs.map((j) => `- ${j.title} (${j.category}) $${j.price}`).join("\n") || "No new jobs this week"}
Stats: ${input.stats.gigsCompleted} gigs done, $${input.stats.earned} earned

Write a personalized weekly digest email.`
  );
}
