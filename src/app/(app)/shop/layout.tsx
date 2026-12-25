import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "Shop Milwaukee sellers | NexGigs",
  description: "Shop products and services from independent Milwaukee sellers. Filter by pickup, shipping or online.",
  path: "/shop",
});

export default function ShopLayout({ children }: { children: React.ReactNode }) {
  return children;
}
