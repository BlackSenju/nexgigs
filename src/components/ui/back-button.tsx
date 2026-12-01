"use client";

import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";

interface BackButtonProps {
  fallbackHref?: string;
  label?: string;
}

export function BackButton({ fallbackHref, label = "Back" }: BackButtonProps) {
  const router = useRouter();

  function handleBack() {
    if (window.history.length > 1) {
      router.back();
    } else if (fallbackHref) {
      router.push(fallbackHref);
    } else {
      router.push("/dashboard");
    }
  }

  return (
    <button
      type="button"
      onClick={handleBack}
      className="mb-4 inline-flex min-h-9 items-center gap-1.5 rounded text-sm font-medium text-fg-muted transition-colors hover:text-foreground"
    >
      <ArrowLeft aria-hidden="true" className="h-4 w-4" />
      {label}
    </button>
  );
}
