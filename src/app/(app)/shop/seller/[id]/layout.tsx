import type { Metadata } from "next";
import { pageMetadata } from "@/lib/seo";

/** Without its own address here, a seller's shop would pass itself off as /shop to search engines. */
export function generateMetadata({ params }: { params: { id: string } }): Metadata {
  return pageMetadata({
    title: "Local seller's shop | NexGigs",
    description: "Products and services from an independent local seller on NexGigs.",
    path: `/shop/seller/${params.id}`,
  });
}

export default function SellerShopLayout({ children }: { children: React.ReactNode }) {
  return children;
}
