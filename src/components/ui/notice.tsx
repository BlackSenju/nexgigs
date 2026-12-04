import { AlertTriangle, CheckCircle2, Info, XCircle, type LucideIcon } from "lucide-react";
import { type ReactNode } from "react";
import { cn } from "@/lib/utils";

export type NoticeTone = "info" | "success" | "warning" | "danger";

const TONES: Record<NoticeTone, { box: string; icon: LucideIcon; iconClass: string }> = {
  info: { box: "border-line-strong bg-surface-raised", icon: Info, iconClass: "text-fg-muted" },
  success: { box: "border-success/30 bg-success/10", icon: CheckCircle2, iconClass: "text-success" },
  warning: { box: "border-warning/30 bg-warning/10", icon: AlertTriangle, iconClass: "text-warning" },
  danger: { box: "border-danger/40 bg-danger/10", icon: XCircle, iconClass: "text-danger" },
};

interface NoticeProps {
  tone?: NoticeTone;
  title?: string;
  children?: ReactNode;
  /** Extra controls, e.g. a retry button. */
  action?: ReactNode;
  className?: string;
}

/**
 * An inline message in the page, used instead of browser alert boxes. Errors
 * are announced immediately; everything else politely.
 */
export function Notice({ tone = "info", title, children, action, className }: NoticeProps) {
  const { box, icon: Icon, iconClass } = TONES[tone];
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      className={cn("flex items-start gap-3 rounded-control border px-4 py-3 text-sm", box, className)}
    >
      <Icon aria-hidden="true" className={cn("mt-0.5 h-4 w-4 shrink-0", iconClass)} />
      <div className="min-w-0 flex-1">
        {title && <p className="font-semibold text-foreground">{title}</p>}
        {children && <div className={cn("leading-6 text-fg-muted", title && "mt-0.5")}>{children}</div>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}
