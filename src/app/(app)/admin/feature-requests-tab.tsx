"use client";

import { useEffect, useMemo, useState } from "react";
import { Copy, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getAdminFeatureRequests, type AdminFeatureRequest } from "@/lib/actions/admin-feature-requests";
import { CONTACT_PREF_LABELS, formatPhone } from "@/lib/feature-requests";
import { countSignupSources } from "@/lib/founders";

const FEATURE_URL = "https://nexgigs.com/feature";
/** Codes already printed on cards, flyers and postcards, plus the channel itself. */
const LINK_CODES = ["card", "flyer", "postcard", "youtube"] as const;

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/**
 * "Behind the Business" requests from /feature. Each one also emails
 * ADMIN_EMAIL and pings Discord when it arrives; this is the full list.
 * Instagram/website links are shown as text, never as live links.
 */
export function FeatureRequestsTab() {
  const [requests, setRequests] = useState<AdminFeatureRequest[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    void getAdminFeatureRequests().then((result) => {
      if (result.ok) setRequests(result.requests);
      else setError(result.error);
    });
  }, []);

  const counts = useMemo(
    () => countSignupSources((requests ?? []).map((r) => ({ source: r.source, inLaunchArea: r.inLaunchArea }))),
    [requests],
  );

  async function copyLink(code: string) {
    try {
      await navigator.clipboard.writeText(`${FEATURE_URL}?src=${code}`);
      setCopied(code);
    } catch {
      setCopied(null);
    }
  }

  if (error) return <p className="text-sm text-danger">{error}</p>;
  if (!requests) return <div className="py-10 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-fg-subtle" /></div>;

  return (
    <div className="space-y-4">
      <section className="p-4 rounded-card bg-card border border-line space-y-3">
        <h3 className="text-sm font-bold text-foreground">
          {requests.length} {requests.length === 1 ? "request" : "requests"}
          <span className="font-normal text-fg-subtle"> · {requests.filter((r) => r.inLaunchArea).length} in the Milwaukee area</span>
        </h3>
        {counts.length > 0 && (
          <table className="w-full text-xs">
            <thead className="text-fg-subtle text-left">
              <tr><th className="py-1">From</th><th className="py-1 text-right">Requests</th><th className="py-1 text-right">In the area</th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {counts.map((row) => (
                <tr key={row.source}>
                  <td className="py-1.5 text-foreground">{row.source}</td>
                  <td className="py-1.5 text-right text-fg-muted">{row.total}</td>
                  <td className="py-1.5 text-right text-fg-muted">{row.inLaunchArea}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div className="flex flex-wrap gap-2">
          {LINK_CODES.map((code) => (
            <Button key={code} size="sm" variant="outline" onClick={() => copyLink(code)}>
              <Copy className="w-3.5 h-3.5" />
              {copied === code ? "Copied" : `/feature?src=${code}`}
            </Button>
          ))}
        </div>
      </section>

      {requests.length === 0 ? (
        <p className="py-8 text-center text-sm text-fg-subtle">No requests yet.</p>
      ) : (
        <ul className="space-y-3">
          {requests.map((r) => (
            <li key={r.id} className="p-4 rounded-card bg-card border border-line text-sm space-y-1">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="font-bold text-foreground">{r.businessName}</p>
                <p className="text-xs text-fg-subtle">{when(r.createdAt)}{r.source ? ` · from ${r.source}` : ""}</p>
              </div>
              <p className="text-fg-muted">{r.whatTheyDo}</p>
              <p className="text-foreground">
                {r.name} · {r.zipCode}{r.inLaunchArea ? "" : " (outside the area)"}
              </p>
              <p className="text-fg-muted break-all">
                {[r.email, r.phone ? formatPhone(r.phone) : null].filter(Boolean).join(" · ")}
                {r.contactPref ? ` · prefers ${CONTACT_PREF_LABELS[r.contactPref].toLowerCase()}` : ""}
              </p>
              {r.link && <p className="text-fg-muted break-all">{r.link}</p>}
              {r.note && <p className="text-fg-muted whitespace-pre-line">{r.note}</p>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
