"use server";

import { z } from "zod";
import { aiModerateContent } from "@/lib/ai";
import { logAuditEvent } from "@/lib/audit";
import { notifyDiscord } from "@/lib/discord";
import { geocodeAddress } from "@/lib/geocode";
import {
  changedParts, editColumns, editFromRow, listInWords, readGigEdit, refuseEdit, type GigEdit, type GigRow,
} from "@/lib/gig-edit";
import { LIVE_HIRE_STATUSES } from "@/lib/gig-payments";
import { moderateJobPosting } from "@/lib/moderation";
import { sendNotification } from "@/lib/notifications";
import { withinLimits } from "@/lib/request-limits";
import { safeError } from "@/lib/safe-error";
import { createClient } from "@/lib/supabase/server";

type Db = ReturnType<typeof createClient>;
export type GigEditState =
  | { state: "ready"; edit: GigEdit; hasApplicants: boolean }
  | { state: "closed" | "hiring"; title: string }
  | { state: "missing" }
  | { state: "failed" };

const TRY_AGAIN = "We couldn't save your changes. Please try again.";
const NOT_YOURS = "You can only edit your own gigs.";
const REFUSALS = {
  missing: NOT_YOURS,
  failed: TRY_AGAIN,
  closed: "This gig isn't open any more, so it can't be edited.",
  hiring: "You're hiring someone for this gig, so it can't be edited. Cancel the hire from its page first.",
} as const;

const EDIT_COLUMNS =
  "title, description, category, duration_type, is_urgent, city, state, neighborhood, is_remote, " +
  "price, price_min, price_max, hourly_rate, team_size_needed, start_date, status";

/** Everyone whose application still stands. */
async function applicantIds(db: Db, jobId: string): Promise<string[]> {
  const { data, error } = await db.from("nexgigs_applications")
    .select("gigger_id").eq("job_id", jobId).neq("status", "rejected");
  if (error) throw error;
  return Array.from(new Set((data ?? []).map((a) => a.gigger_id).filter((id): id is string => Boolean(id))));
}

async function loadState(db: Db, jobId: string, userId: string): Promise<GigEditState> {
  const [job, hire, applicants, priv] = await Promise.all([
    db.from("nexgigs_jobs").select(EDIT_COLUMNS).eq("id", jobId).eq("poster_id", userId).maybeSingle(),
    db.from("nexgigs_hired_jobs").select("id").eq("job_id", jobId).in("status", [...LIVE_HIRE_STATUSES]).limit(1).maybeSingle(),
    applicantIds(db, jobId),
    // The ZIP code is private: a session reads its own gigs' through this function.
    db.rpc("nexgigs_my_jobs_private"),
  ]);
  const error = job.error ?? hire.error ?? priv.error;
  if (error) throw error;
  // The column list is built from two strings, so the row type is stated here.
  const row = job.data as unknown as (Omit<GigRow, "zip_code"> & { status: string | null }) | null;
  if (!row) return { state: "missing" };
  if (row.status !== "open") return { state: "closed", title: row.title };
  if (hire.data) return { state: "hiring", title: row.title };
  const zip = (priv.data ?? []).find((j) => j.id === jobId)?.zip_code ?? null;
  return { state: "ready", edit: editFromRow({ ...row, zip_code: zip }), hasApplicants: applicants.length > 0 };
}

/** What the edit page shows: the gig as it is now, or why it can't be edited. */
export async function getGigForEdit(jobId: string): Promise<GigEditState> {
  if (!z.uuid().safeParse(jobId).success) return { state: "missing" };
  const db = createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return { state: "missing" };
  try {
    return await loadState(db, jobId, user.id);
  } catch (error) {
    safeError("gigEdit.load", error);
    return { state: "failed" };
  }
}

/** The location columns for a gig that moved. A failed lookup clears the old point rather than keep a wrong one. */
async function newPlace(from: GigEdit, to: GigEdit) {
  if (from.city === to.city && from.state === to.state && from.zipCode === to.zipCode) return {};
  const geo = await geocodeAddress(`${to.zipCode} ${to.city} ${to.state}`);
  const movedCity = from.city !== to.city || from.state !== to.state;
  // A neighborhood left over from the old city is dropped; one they typed is kept.
  const neighborhood = movedCity && to.neighborhood === from.neighborhood ? geo?.neighborhood ?? null : to.neighborhood || null;
  return { latitude: geo?.latitude ?? null, longitude: geo?.longitude ?? null, neighborhood };
}

/** Tells everyone who applied what changed. Returns how many were told. */
async function tellApplicants(db: Db, jobId: string, oldTitle: string, parts: string[]): Promise<number> {
  try {
    const ids = await applicantIds(db, jobId);
    const sent = await Promise.allSettled(ids.map((userId) => sendNotification({
      userId,
      type: "application",
      title: "A gig you applied to changed",
      body: `The poster of "${oldTitle}" changed the ${listInWords(parts)}. Check it still works for you.`,
      link: `/jobs/${jobId}`,
    })));
    sent.forEach((result) => { if (result.status === "rejected") safeError("gigEdit.notify", result.reason); });
    return sent.filter((result) => result.status === "fulfilled").length;
  } catch (error) {
    safeError("gigEdit.applicants", error);
    return 0;
  }
}

/** The same background check a new gig gets: flags it to the team, never blocks. */
async function flagIfUnsafe(edit: GigEdit, userId: string): Promise<void> {
  try {
    const check = await aiModerateContent({ content: `${edit.title} ${edit.description}`, contentType: "job" });
    if (check.safe) return;
    await notifyDiscord("security_alert", {
      message: `AI flagged edited gig: ${edit.title}. Issues: ${check.issues.join(", ")}`, user: userId,
    });
  } catch (error) {
    safeError("gigEdit.aiModeration", error);
  }
}

type SaveResult = { ok: true; told: number } | { ok: false; error: string };

/** Saves an edit to the signed-in member's own open gig. The limits are in lib/gig-edit.ts. */
export async function saveGigEdit(jobId: string, input: unknown): Promise<SaveResult> {
  if (!z.uuid().safeParse(jobId).success) return { ok: false, error: NOT_YOURS };
  const db = createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return { ok: false, error: "Sign in to edit your gig." };
  if (!(await withinLimits([["gigEditPerUser", user.id]]))) {
    return { ok: false, error: "That's a lot of changes at once. Wait a few minutes and try again." };
  }

  try {
    const current = await loadState(db, jobId, user.id);
    if (current.state !== "ready") return { ok: false, error: REFUSALS[current.state] };
    const from = current.edit;
    const read = readGigEdit(input, from, new Date());
    if (read.error !== undefined) return { ok: false, error: read.error };
    const to = read.edit;
    const refusal = refuseEdit(from, to, current.hasApplicants);
    if (refusal) return { ok: false, error: refusal };
    const parts = changedParts(from, to);
    if (parts.length === 0) return { ok: true, told: 0 };

    const wordsChanged = from.title !== to.title || from.description !== to.description;
    const moderation = moderateJobPosting({ title: to.title, description: to.description, category: to.category });
    if (wordsChanged && moderation.blocked) {
      return { ok: false, error: moderation.blockReason ?? "This gig contains prohibited content." };
    }

    const { data: saved, error } = await db.from("nexgigs_jobs")
      .update({ ...editColumns(to), ...(await newPlace(from, to)), updated_at: new Date().toISOString() })
      // Checked again as it saves: the gig may have closed since it was loaded.
      .eq("id", jobId).eq("poster_id", user.id).eq("status", "open")
      .select("id");
    if (error?.code === "NG001") return { ok: false, error: REFUSALS.hiring };
    if (error?.code === "NG002") return { ok: false, error: "Someone applied while you were editing. Reload the gig to see which details you can change." };
    if (error) throw error;
    if (!saved?.length) return { ok: false, error: REFUSALS.closed };

    // Read again after saving, so someone who applied in the meantime is told too.
    const [told] = await Promise.all([
      tellApplicants(db, jobId, from.title, parts),
      wordsChanged ? flagIfUnsafe(to, user.id) : undefined,
      logAuditEvent(user.id, "job.updated", "job", jobId, { changed: parts }).catch((e) => safeError("gigEdit.audit", e)),
    ]);
    return { ok: true, told };
  } catch (error) {
    return { ok: false, error: safeError("gigEdit.save", error, TRY_AGAIN) };
  }
}
