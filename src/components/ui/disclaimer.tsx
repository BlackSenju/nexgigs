"use client";

import { AlertTriangle, Info } from "lucide-react";
import { cn } from "@/lib/utils";

interface DisclaimerProps {
  text: string;
  variant?: "warning" | "info";
  className?: string;
}

export function Disclaimer({ text, variant = "info", className }: DisclaimerProps) {
  return (
    <div
      className={cn(
        "flex gap-3 rounded-control border px-4 py-3 text-xs leading-5 text-fg-muted",
        variant === "warning"
          ? "border-warning/30 bg-warning/10"
          : "border-line-strong bg-surface-raised",
        className
      )}
    >
      {variant === "warning" ? (
        <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
      ) : (
        <Info aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-fg-subtle" />
      )}
      <span>{text}</span>
    </div>
  );
}
