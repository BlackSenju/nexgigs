import { jsonLd } from "@/lib/seo";

/** Structured data for search engines. Shows nothing on the page. */
export function JsonLd({ data }: { data: Record<string, unknown> }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(data) }} />;
}
