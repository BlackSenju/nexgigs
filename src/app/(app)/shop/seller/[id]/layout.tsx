import type { Metadata } from "next";
import { pageMetadata } from "@/lib/seo";

/** Without its own address here, a seller's shop would pass itself off as /shop to search engines. */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  return pageMetadata({
    title: "Local seller's shop | NexGigs",
    description: "Products and services from an independent local seller on NexGigs.",
    path: `/shop/seller/${id}`,
  });
}

export default function SellerShopLayout({ children }: { children: React.ReactNode }) {
  return children;
}
