"use server";

import { isAdmin } from "@/lib/actions/admin";
import { createAdminClient } from "@/lib/supabase/admin";
import { CONTACT_PREFS, type ContactPref } from "@/lib/feature-requests";

export interface AdminFeatureRequest {
  id: string;
  name: string;
  businessName: string;
  whatTheyDo: string;
  zipCode: string;
  inLaunchArea: boolean;
  email: string | null;
  phone: string | null;
  contactPref: ContactPref | null;
  link: string | null;
  note: string | null;
  /** The ?src= code, or null when the link had none. */
  source: string | null;
  createdAt: string;
}

type Fail = { ok: false; error: string };

/** Most requests listed on one screen. */
const LIST_LIMIT = 500;

const isContactPref = (value: unknown): value is ContactPref =>
  typeof value === "string" && (CONTACT_PREFS as readonly string[]).includes(value);

/** "Get featured" requests from /feature, newest first. Admins only. */
export async function getAdminFeatureRequests(): Promise<{ ok: true; requests: AdminFeatureRequest[] } | Fail> {
  if (!(await isAdmin())) return { ok: false, error: "Admin access required." };
  const { data, error } = await createAdminClient()
    .from("nexgigs_feature_requests")
    .select("id, contact_name, business_name, what_they_do, zip_code, in_launch_area, email, phone, contact_pref, link, note, signup_source, created_at")
    .order("created_at", { ascending: false })
    .limit(LIST_LIMIT);
  if (error) {
    console.error("[admin-feature-requests.list]", error.message);
    return { ok: false, error: "Couldn't load feature requests. Try again." };
  }
  return {
    ok: true,
    requests: (data ?? []).map((row) => ({
      id: row.id,
      name: row.contact_name,
      businessName: row.business_name,
      whatTheyDo: row.what_they_do,
      zipCode: row.zip_code,
      inLaunchArea: row.in_launch_area,
      email: row.email,
      phone: row.phone,
      contactPref: isContactPref(row.contact_pref) ? row.contact_pref : null,
      link: row.link,
      note: row.note,
      source: row.signup_source,
      createdAt: row.created_at,
    })),
  };
}
