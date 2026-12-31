import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { buildProfile, improveJobDescription, professionalRewrite, RepeatedAnswer, suggestPricing, suggestReply } from "@/lib/ai";
import { moderateContent } from "@/lib/moderation";
import { claimAiUse, releaseAiUse, type AiUse } from "@/lib/ai-usage";
import { aiLimitMessage, type AiFeature } from "@/lib/ai-limits";
import { recordAiTokens } from "@/lib/ai-token-log";
import { apiError, rateLimited } from "@/lib/api-response";
import { draftListing } from "@/lib/listing-draft";
import { readDraftRequest } from "@/lib/listing-draft-rules";
import { withinLimit } from "@/lib/request-limits";
import { safeError } from "@/lib/safe-error";

/** Cuts text without leaving half an emoji at the end, which the AI service may refuse. */
const shorten = (text: string, max: number) => text.slice(0, max).replace(/[\uD800-\uDBFF]$/, "");
const textField = (value: unknown, max: number) => (typeof value === "string" ? shorten(value, max) : "");

const MAX_DESCRIPTION = 10_000;
const MAX_EARLIER = 3;
const MAX_EARLIER_LENGTH = 1500;

/** The last few answers this member saw for the listing, as sent by the page. */
function earlierAnswers(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((answer): answer is string => typeof answer === "string" && answer.trim() !== "")
    .slice(-MAX_EARLIER)
    .map((answer) => shorten(answer, MAX_EARLIER_LENGTH));
}

/**
 * POST /api/ai/suggest
 * AI-powered suggestions for job titles, descriptions, and content.
 */
export async function POST(request: NextRequest) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    return apiError("not_authenticated", "Not authenticated");
  }

  const body = await request.json();
  const { type, price, content } = body;
  // Long text costs more per request. A cut description would lose facts in the rewrite, so it is refused.
  if (typeof body.description === "string" && body.description.length > MAX_DESCRIPTION) {
    return apiError("invalid_request", `This description is too long for AI help. Keep it under ${MAX_DESCRIPTION.toLocaleString("en-US")} characters.`);
  }
  const title = textField(body.title, 300);
  const description = textField(body.description, MAX_DESCRIPTION);
  const category = textField(body.category, 100);

  // Which daily allowance each request uses. Pricing and replies have their
  // own, so the plan has to include them.
  const featureMap: Record<string, AiFeature> = {
    job_description: "tips",
    rewrite: "rewrite",
    pricing: "pricing",
    reply: "reply",
    profile_builder: "tips",
    listing_draft: "listing_draft",
  };
  const feature = typeof type === "string" && Object.hasOwn(featureMap, type) ? featureMap[type] : undefined;

  // A listing draft starts from one line, sent as `content`, so the check below reads it.
  const draftAsk = type === "listing_draft" ? readDraftRequest(body) : null;
  if (draftAsk && "error" in draftAsk) return apiError("invalid_request", draftAsk.error);

  try {
    // Content moderation first — block if prohibited
    const textToCheck = type === "job_description" || type === "rewrite" ? `${title} ${description}` : content || `${title} ${description}`;
    const modResult = moderateContent(textToCheck);

    if (modResult.blocked) {
      return NextResponse.json({
        blocked: true,
        reason: modResult.blockReason,
        warnings: modResult.warnings,
      });
    }

    // Too little to draft from: ask for one more detail. Nothing is used or counted.
    if (draftAsk && "needsMore" in draftAsk) return NextResponse.json({ needsMore: draftAsk.needsMore });

    // Then the plan and today's use, counted before the AI runs. A failed call
    // gives it back. Requests that don't use the AI skip this.
    if (feature && !(await withinLimit("aiPerUser", user.id))) {
      return rateLimited(10 * 60, "That's a lot of AI requests. Wait a few minutes and try again.");
    }
    const use = feature ? await claimAiUse(user.id, feature) : null;
    if (feature && use && !use.allowed) {
      return NextResponse.json(
        { error: aiLimitMessage(feature, use.limit ?? 0), upgrade: true, remaining: 0, limit: use.limit, tier: use.tier },
        { status: use.limit === 0 ? 403 : 429 }
      );
    }
    const giveBack = (used: AiUse | null) => (used ? releaseAiUse(used) : undefined);
    const usage = use && { remaining: use.remaining, limit: use.limit };

    if (type === "job_description") {
      try {
        const result = await improveJobDescription({
          title: title || "",
          description: description || "",
          category: category || "",
          price: price ? Number(price) : undefined,
          previous: earlierAnswers(body.previous),
        });

        return NextResponse.json({
          suggestions: result.suggestions,
          usage,
          warnings: modResult.warnings,
        });
      } catch (error) {
        await giveBack(use);
        if (error instanceof RepeatedAnswer) return apiError("invalid_request", "No new tips this time. This didn’t count toward your limit.");
        safeError("ai.job_description", error);
        return apiError("server_error", "AI tips aren't available right now. This one wasn't counted, so try again later.");
      }
    }

    if (type === "rewrite") {
      try {
        const result = await professionalRewrite({
          title: title || "",
          description: description || "",
          category: category || "",
          type: body.listingType === "shop" ? "shop" : "job",
          price: price ? Number(price) : undefined,
          previous: earlierAnswers(body.previous),
        });

        return NextResponse.json({
          rewrittenTitle: result.rewrittenTitle,
          rewrittenDescription: result.rewrittenDescription,
          usage,
          warnings: modResult.warnings,
        });
      } catch (error) {
        await giveBack(use);
        if (error instanceof RepeatedAnswer) return apiError("invalid_request", "The rewrite repeated text you already have. This didn’t count toward your limit.");
        safeError("ai.rewrite", error);
        return apiError("server_error", "AI rewrite unavailable. Try again later.");
      }
    }

    if (type === "reply") {
      try {
        const result = await suggestReply({
          conversationContext: body.conversationContext || "",
          userRole: body.userRole || "gigger",
          jobTitle: body.jobTitle,
        });
        return NextResponse.json(result);
      } catch (error) {
        safeError("ai.reply", error);
        await giveBack(use);
        return NextResponse.json({
          suggestions: [
            "Thanks for reaching out! I'd be happy to discuss this further.",
            "That sounds great. When would be a good time to connect?",
            "I appreciate the offer. Let me review and get back to you shortly.",
          ],
        });
      }
    }

    if (type === "pricing") {
      try {
        const result = await suggestPricing({
          title: title || "",
          description: description || "",
          category: category || "",
          listingType: body.listingType || "service",
          sessionDuration: body.sessionDuration,
          sessionFormat: body.sessionFormat,
          recurringInterval: body.recurringInterval,
        });
        return NextResponse.json(result);
      } catch (error) {
        safeError("ai.pricing", error);
        await giveBack(use);
        return apiError("server_error", "Pricing AI unavailable. Try again later.");
      }
    }

    if (type === "profile_builder") {
      try {
        const result = await buildProfile({
          name: body.name || "",
          skills: body.skills || [],
          experience: body.experience || "",
          city: body.city || "",
          isGigger: body.isGigger ?? true,
          isPoster: body.isPoster ?? false,
        });
        return NextResponse.json(result);
      } catch (error) {
        safeError("ai.profile_builder", error);
        await giveBack(use);
        return apiError("server_error", "Profile builder unavailable");
      }
    }

    if (draftAsk && "request" in draftAsk) {
      try {
        const result = await draftListing(draftAsk.request);
        // The tokens are kept whatever came of it, so the real cost can be added up.
        await recordAiTokens({ feature: "listing_draft", outcome: result.outcome, ...result.tokens });
        if (result.outcome === "drafted") {
          return NextResponse.json({ draft: result.draft, usage, warnings: result.warnings });
        }
        // Nothing to show for it, so it doesn't count toward today's drafts. The AI
        // still ran, so that is free only so many times a day: after that it counts.
        const counted = !(await withinLimit("listingDraftFreeTryPerUser", user.id));
        if (!counted) await giveBack(use);
        if (result.outcome === "needs_more") return NextResponse.json({ needsMore: result.question, counted });
        if (result.outcome === "blocked") return NextResponse.json({ blocked: true, reason: result.reason });
        if (result.outcome === "broke_rules") {
          return apiError("invalid_request", `That draft added something you didn’t say, so we threw it away.${counted ? "" : " It didn’t count toward your limit."} Try again, or add a detail to your line.`);
        }
        return apiError("server_error", `We couldn't write a draft this time.${counted ? " Try again." : " This one wasn't counted, so try again."}`);
      } catch (error) {
        await giveBack(use);
        safeError("ai.listing_draft", error);
        return apiError("server_error", "Drafts aren't available right now. This one wasn't counted, so try again later.");
      }
    }

    if (type === "moderate") {
      return NextResponse.json({
        approved: modResult.approved,
        warnings: modResult.warnings,
        blocked: modResult.blocked,
        blockReason: modResult.blockReason,
      });
    }

    return apiError("invalid_request", "Invalid type");
  } catch (error) {
    return apiError("server_error", safeError("ai.suggest", error, "AI service unavailable"));
  }
}
