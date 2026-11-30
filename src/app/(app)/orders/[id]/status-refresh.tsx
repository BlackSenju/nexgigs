"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

const INTERVAL_MS = 4000;
const MAX_CHECKS = 30; // about two minutes

/** Re-renders the order page while Stripe's confirmation is on its way. */
export function StatusRefresh() {
  const router = useRouter();
  useEffect(() => {
    let checks = 0;
    const timer = window.setInterval(() => {
      checks += 1;
      router.refresh();
      if (checks >= MAX_CHECKS) window.clearInterval(timer);
    }, INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [router]);
  return null;
}
