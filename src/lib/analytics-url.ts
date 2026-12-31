/**
 * The page address as analytics may see it. An unsubscribe link carries a
 * member's private code in `t`, which visit counts have no use for.
 */
export function analyticsUrl(address: string): string {
  const url = new URL(address);
  if (!url.searchParams.has("t")) return address;
  url.searchParams.delete("t");
  return url.toString();
}
