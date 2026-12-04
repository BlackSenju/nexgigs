"use server";

import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isAdmin } from "@/lib/actions/admin";
import { logAuditEvent } from "@/lib/audit";
import { safeError } from "@/lib/safe-error";
import type { ReportReason, ReportTarget } from "@/lib/safety";

export interface AdminReport {
  id: string;
  targetType: ReportTarget;
  targetId: string;
  /** Where to look at what was reported, when there is a page for it. */
  targetHref: string | null;
  reason: ReportReason;
  details: string | null;
  evidence: Record<string, unknown>;
  status: "open" | "actioned" | "dismissed";
  resolutionNote: string | null;
  createdAt: string;
  resolvedAt: string | null;
  reporter: { id: string; name: string } | null;
  reported: { id: string; name: string; suspended: boolean; openReports: number } | null;
}

const name = (p: { first_name: string | null; last_initial: string | null } | undefined) =>
  p?.first_name ? `${p.first_name}${p.last_initial ? ` ${p.last_initial}.` : ""}` : "A former member";

function targetHref(type: string, id: string, evidence: Record<string, unknown>): string | null {
  switch (type) {
    case "member": return `/profile/${id}`;
    case "listing": return `/shop/${id}`;
    case "storefront": return typeof evidence.slug === "string" ? `/store/${encodeURIComponent(evidence.slug)}` : null;
    case "gig": return `/jobs/${id}`;
    default: return null; // messages and orders: the evidence is shown instead
  }
}

/** The review queue: open reports oldest first, or recently closed ones. */
export async function getAdminReports(view: "open" | "closed" = "open"): Promise<{ reports: AdminReport[]; error?: string }> {
  if (!(await isAdmin())) return { reports: [], error: "Not authorized" };
  const admin = createAdminClient();

  const query = admin.from("nexgigs_reports").select("*").limit(100);
  const { data: rows, error } = view === "open"
    ? await query.eq("status", "open").order("created_at", { ascending: true })
    : await query.neq("status", "open").order("resolved_at", { ascending: false });
  if (error) return { reports: [], error: safeError("adminReports.list", error, "We couldn't load reports.") };
  if (!rows?.length) return { reports: [] };

  const people = Array.from(new Set(rows.flatMap((r) => [r.reporter_id, r.reported_user_id]).filter((id): id is string => Boolean(id))));
  const reportedIds = Array.from(new Set(rows.map((r) => r.reported_user_id).filter((id): id is string => Boolean(id))));
  const [{ data: profiles }, { data: openAgainst }] = await Promise.all([
    admin.from("nexgigs_profiles")
      .select("id, first_name, last_initial, suspended_at, verification_tier").in("id", people),
    admin.from("nexgigs_reports").select("reported_user_id").eq("status", "open").in("reported_user_id", reportedIds),
  ]);
  const byId = new Map((profiles ?? []).map((p) => [p.id, p]));
  const openCount = new Map<string, number>();
  for (const r of openAgainst ?? []) {
    if (r.reported_user_id) openCount.set(r.reported_user_id, (openCount.get(r.reported_user_id) ?? 0) + 1);
  }

  return {
    reports: rows.map((r) => {
      const evidence = (r.evidence ?? {}) as Record<string, unknown>;
      const reported = r.reported_user_id ? byId.get(r.reported_user_id) : undefined;
      return {
        id: r.id,
        targetType: r.target_type as ReportTarget,
        targetId: r.target_id,
        targetHref: targetHref(r.target_type, r.target_id, evidence),
        reason: r.reason as ReportReason,
        details: r.details,
        evidence,
        status: r.status as AdminReport["status"],
        resolutionNote: r.resolution_note,
        createdAt: r.created_at,
        resolvedAt: r.resolved_at,
        reporter: { id: r.reporter_id, name: name(byId.get(r.reporter_id)) },
        reported: r.reported_user_id ? {
          id: r.reported_user_id,
          name: name(reported),
          suspended: Boolean(reported?.suspended_at) || reported?.verification_tier === "suspended",
          openReports: openCount.get(r.reported_user_id) ?? 0,
        } : null,
      };
    }),
  };
}

const resolveInput = z.object({
  reportId: z.string().uuid(),
  outcome: z.enum(["actioned", "dismissed"]),
  note: z.string().trim().max(1000).optional(),
});

/**
 * Close a report, and every other open report about the same thing: one
 * decision per listing, message or member.
 */
export async function adminResolveReport(input: z.input<typeof resolveInput>): Promise<{ ok: true; closed: number } | { ok: false; error: string }> {
  if (!(await isAdmin())) return { ok: false, error: "Not authorized" };
  const parsed = resolveInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Check the note and try again." };
  const { reportId, outcome, note } = parsed.data;

  const { data: { user } } = await createClient().auth.getUser();
  const admin = createAdminClient();
  const { data: report } = await admin.from("nexgigs_reports")
    .select("target_type, target_id").eq("id", reportId).maybeSingle();
  if (!report) return { ok: false, error: "That report wasn't found" };

  const { data: closed, error } = await admin.from("nexgigs_reports")
    .update({
      status: outcome,
      resolution_note: note || null,
      resolved_by: user?.id ?? null,
      resolved_at: new Date().toISOString(),
    })
    .eq("target_type", report.target_type)
    .eq("target_id", report.target_id)
    .eq("status", "open")
    .select("id");
  if (error) return { ok: false, error: safeError("adminReports.resolve", error, "We couldn't close that report.") };

  await logAuditEvent(user?.id ?? null, "admin.action", "report", reportId, {
    action: `report_${outcome}`, closed: closed?.length ?? 0,
  });
  return { ok: true, closed: closed?.length ?? 0 };
}
