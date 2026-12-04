"use client";

import { useMemo, useState } from "react";
import { Copy, Link2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { AdminFounder } from "@/lib/actions/admin-founders";
import { SIGNUP_SOURCES, countSignupSources } from "@/lib/founders";

const FOUNDERS_URL = "https://nexgigs.com/founders";
/** Rows shown; anyone can make up a ?src= code, so the rest are summed up in one line. */
const MAX_ROWS = 20;

/** What each row means, for the codes that aren't a platform name. */
const SOURCE_NOTES: Record<string, string> = {
  invite: "a founder's invite link",
  unknown: "no code on the link (typed in, or shared without ?src=)",
};

/**
 * Sign-ups per source (?src= on the /founders link), and the links to use in
 * posts, bios and flyers so the counts mean something.
 */
export function FounderSourcesPanel({ founders }: { founders: AdminFounder[] }) {
  const counts = useMemo(() => countSignupSources(founders), [founders]);
  const [copied, setCopied] = useState<string | null>(null);

  async function copyLink(source: string) {
    try {
      await navigator.clipboard.writeText(`${FOUNDERS_URL}?src=${source}`);
      setCopied(source);
    } catch {
      setCopied(null);
    }
  }

  return (
    <section className="p-4 rounded-xl bg-card border border-zinc-800 space-y-4">
      <h3 className="text-sm font-bold text-foreground">Where sign-ups came from</h3>

      {counts.length === 0 ? (
        <p className="text-xs text-zinc-500">No sign-ups yet.</p>
      ) : (
        <table className="w-full text-xs">
          <thead className="text-zinc-500 text-left">
            <tr><th className="py-1">From</th><th className="py-1 text-right">Sign-ups</th><th className="py-1 text-right">In the area</th></tr>
          </thead>
          <tbody className="divide-y divide-zinc-800">
            {counts.slice(0, MAX_ROWS).map((row) => (
              <tr key={row.source}>
                <td className="py-1.5 text-foreground">
                  {row.source}
                  {SOURCE_NOTES[row.source] && <span className="block text-zinc-500">{SOURCE_NOTES[row.source]}</span>}
                </td>
                <td className="py-1.5 text-right text-zinc-300">{row.total}</td>
                <td className="py-1.5 text-right text-zinc-300">{row.inLaunchArea}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {counts.length > MAX_ROWS && (
        <p className="text-xs text-zinc-500">
          And {counts.length - MAX_ROWS} more codes with{" "}
          {counts.slice(MAX_ROWS).reduce((sum, row) => sum + row.total, 0)} sign-ups between them.
        </p>
      )}

      <div className="space-y-2">
        <p className="text-xs text-zinc-400 flex items-center gap-1.5">
          <Link2 className="w-3.5 h-3.5" />
          Use these links in posts, bios and flyers. Any other code works too, like ?src=flyer-barbershop.
        </p>
        <div className="flex flex-wrap gap-2">
          {SIGNUP_SOURCES.map((source) => (
            <Button key={source} size="sm" variant="outline" onClick={() => copyLink(source)}>
              <Copy className="w-3.5 h-3.5 mr-1.5" />
              {copied === source ? "Copied" : `?src=${source}`}
            </Button>
          ))}
        </div>
      </div>
    </section>
  );
}
