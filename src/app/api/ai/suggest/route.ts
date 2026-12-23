import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { buildProfile, improveJobDescription, professionalRewrite, suggestPricing, suggestReply } from "@/lib/ai";
import { moderateContent } from "@/lib/moderation";
import { claimAiUse, releaseAiUse, type AiUse } from "@/lib/ai-usage";
import { aiLimitMessage, type AiFeature } from "@/lib/ai-limits";
import { apiError } from "@/lib/api-response";
import { safeError } from "@/lib/safe-error";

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
  const { type, title, description, category, price, content } = body;

  // Which daily allowance each request uses. Pricing and replies have their
  // own, so the plan has to include them.
  const featureMap: Record<string, AiFeature> = {
    job_description: "tips",
    rewrite: "rewrite",
    pricing: "pricing",
    reply: "reply",
    profile_builder: "tips",
  };
  const feature = Object.hasOwn(featureMap, type) ? featureMap[type] : undefined;

  try {
    // Content moderation first — block if prohibited
    const textToCheck = content || `${title || ""} ${description || ""}`;
    const modResult = moderateContent(textToCheck);

    if (modResult.blocked) {
      return NextResponse.json({
        blocked: true,
        reason: modResult.blockReason,
        warnings: modResult.warnings,
      });
    }

    // Then the plan and today's use, counted before the AI runs. A failed call
    // gives it back. Requests that don't use the AI skip this.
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
        });

        return NextResponse.json({
          suggestions: result.suggestions?.length ? result.suggestions : ["Your listing looks good! Consider adding more details about timeline and requirements."],
          improvedDescription: result.improvedDescription,
          usage,
          warnings: modResult.warnings,
        });
      } catch (error) {
        safeError("ai.job_description", error);
        await giveBack(use);
        // AI unavailable — return rule-based suggestions instead
        const suggestions = [];
        if (!title || title.length < 15) suggestions.push("Make your title more descriptive — specific titles get 2x more applicants.");
        if (!description || description.length < 50) suggestions.push("Add more details to your description — what needs to be done, tools needed, timeline.");
        if (!price) suggestions.push("Adding a budget helps giggers know if the job is right for them.");
        if (suggestions.length === 0) suggestions.push("Your listing looks good!");
        return NextResponse.json({ suggestions, warnings: modResult.warnings });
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
        });

        return NextResponse.json({
          rewrittenTitle: result.rewrittenTitle,
          rewrittenDescription: result.rewrittenDescription,
          usage,
          warnings: modResult.warnings,
        });
      } catch (error) {
        safeError("ai.rewrite", error);
        await giveBack(use);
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
