import { cn } from "@/lib/utils";
import { ButtonHTMLAttributes, forwardRef } from "react";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "outline" | "ghost" | "danger";
  size?: "sm" | "md" | "lg";
}

const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = "primary", size = "md", disabled, ...props }, ref) => {
    return (
      <button
        ref={ref}
        disabled={disabled}
        className={cn(
          "inline-flex items-center justify-center rounded-lg font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-accent disabled:opacity-50 disabled:cursor-not-allowed",
          {
            "bg-brand-orange text-brand-black hover:bg-brand-accent active:bg-orange-500":
              variant === "primary",
            "bg-card text-white hover:bg-zinc-600 active:bg-zinc-700":
              variant === "secondary",
            "border border-zinc-700 text-foreground hover:border-zinc-500 hover:bg-card active:bg-zinc-800":
              variant === "outline",
            "text-zinc-400 hover:text-white hover:bg-card":
              variant === "ghost",
            "bg-brand-red text-white hover:bg-red-600":
              variant === "danger",
          },
          {
            "px-3 py-1.5 text-sm": size === "sm",
            "min-h-10 px-4 py-2 text-sm": size === "md",
            "min-h-12 px-5 py-3 text-base": size === "lg",
          },
          className
        )}
        {...props}
      />
    );
  }
);

Button.displayName = "Button";
export { Button };
