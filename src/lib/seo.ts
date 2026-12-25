import type { Metadata } from "next";
import { LIVE_SITE_URL } from "@/lib/site-url";

/** The picture shown when a NexGigs link is shared and the page has none of its own. */
const SHARE_IMAGE = {
  url: "/media/share-card.png",
  width: 1200,
  height: 630,
  alt: "NexGigs. Your city. Your skill. Your money.",
};

const DESCRIPTION_LENGTH = 160;

/** One line of plain text, cut at a word, for a description a member wrote. */
export function summarize(text: string | null | undefined, fallback: string): string {
  const line = text?.replace(/\s+/g, " ").trim();
  if (!line) return fallback;
  if (line.length <= DESCRIPTION_LENGTH) return line;
  const cut = line.slice(0, DESCRIPTION_LENGTH - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > 0 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

/**
 * Title, description, address and share preview for a public page. `path` is
 * the page's one real address: search engines count filtered or tagged copies
 * (`/jobs?q=…`, `/founders?src=…`) as this page. Leave it out only for the
 * site-wide default, which every page without its own inherits. Next.js replaces a parent's
 * `openGraph` instead of merging it, so each page states all of it here.
 */
export function pageMetadata({ title, description, path, shareTitle = title, image }: {
  title: string;
  description: string;
  path?: string;
  shareTitle?: string;
  image?: { url: string; alt: string };
}): Metadata {
  const images = [image ?? SHARE_IMAGE];
  return {
    title,
    description,
    ...(path ? { alternates: { canonical: path } } : {}),
    openGraph: { title: shareTitle, description, ...(path ? { url: path } : {}), siteName: "NexGigs", type: "website", images },
    twitter: { card: "summary_large_image", title: shareTitle, description, images },
  };
}

/** For a page search engines shouldn't list, such as a gig that has closed. */
export const NOT_LISTED: Metadata["robots"] = { index: false, follow: true };

/** Structured data as script text. `<` is escaped so member text can't close the tag. */
export function jsonLd(data: Record<string, unknown>): string {
  return JSON.stringify({ "@context": "https://schema.org", ...data }).replace(/</g, "\\u003c");
}

/** Who runs the site, for the home page. */
export const SITE_JSON_LD = {
  "@graph": [
    {
      "@type": "Organization",
      "@id": `${LIVE_SITE_URL}/#organization`,
      name: "NexGigs",
      url: LIVE_SITE_URL,
      logo: `${LIVE_SITE_URL}/icons/connected-n-512.png`,
    },
    {
      "@type": "WebSite",
      "@id": `${LIVE_SITE_URL}/#website`,
      name: "NexGigs",
      url: LIVE_SITE_URL,
      publisher: { "@id": `${LIVE_SITE_URL}/#organization` },
    },
  ],
};
