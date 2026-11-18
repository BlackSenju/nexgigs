import { cn } from "@/lib/utils";
import { InputHTMLAttributes, forwardRef } from "react";

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
}

const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ className, label, error, id, "aria-describedby": description, ...props }, ref) => {
    const errorId = error && id ? `${id}-error` : undefined;
    return (
      <div className="space-y-1">
        {label && (
          <label htmlFor={id} className="block text-sm font-medium text-zinc-300">
            {label}
          </label>
        )}
        <input
          {...props}
          ref={ref}
          id={id}
          aria-invalid={error ? true : props["aria-invalid"]}
          aria-describedby={[description, errorId].filter(Boolean).join(" ") || undefined}
          className={cn(
            "min-h-11 w-full rounded-lg border bg-card px-3.5 py-2.5 text-foreground placeholder:text-zinc-400 transition-colors focus:border-brand-accent focus:outline-none focus:ring-1 focus:ring-brand-accent",
            error ? "border-red-400" : "border-zinc-700",
            className
          )}
        />
        {error && <p id={errorId} className="text-sm text-red-300">{error}</p>}
      </div>
    );
  }
);

Input.displayName = "Input";
export { Input };
