import {
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
  forwardRef,
} from "react";
import { cn } from "@/lib/utils";

interface FieldExtras {
  label?: string;
  error?: string;
  /** Helper text under the field, e.g. what the value is used for. */
  hint?: ReactNode;
}

/** Label, hint and error around a control, wired up for screen readers. */
function describe(id: string | undefined, error: string | undefined, hint: ReactNode, described?: string) {
  const errorId = error && id ? `${id}-error` : undefined;
  const hintId = hint && id ? `${id}-hint` : undefined;
  return {
    errorId,
    hintId,
    describedBy: [described, hintId, errorId].filter(Boolean).join(" ") || undefined,
  };
}

function FieldShell({ id, label, error, hint, errorId, hintId, children }: FieldExtras & {
  id?: string;
  errorId?: string;
  hintId?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      {label && <label htmlFor={id} className="field-label">{label}</label>}
      {children}
      {hint && !error && <p id={hintId} className="text-xs text-fg-subtle">{hint}</p>}
      {error && <p id={errorId} className="text-sm text-danger">{error}</p>}
    </div>
  );
}

type InputProps = InputHTMLAttributes<HTMLInputElement> & FieldExtras;

const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ className, label, error, hint, id, "aria-describedby": described, ...props }, ref) => {
    const { errorId, hintId, describedBy } = describe(id, error, hint, described);
    return (
      <FieldShell id={id} label={label} error={error} hint={hint} errorId={errorId} hintId={hintId}>
        <input
          {...props}
          ref={ref}
          id={id}
          aria-invalid={error ? true : props["aria-invalid"]}
          aria-describedby={describedBy}
          className={cn("field", error && "border-danger", className)}
        />
      </FieldShell>
    );
  },
);
Input.displayName = "Input";

type TextareaProps = TextareaHTMLAttributes<HTMLTextAreaElement> & FieldExtras;

const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, label, error, hint, id, rows = 4, "aria-describedby": described, ...props }, ref) => {
    const { errorId, hintId, describedBy } = describe(id, error, hint, described);
    return (
      <FieldShell id={id} label={label} error={error} hint={hint} errorId={errorId} hintId={hintId}>
        <textarea
          {...props}
          ref={ref}
          id={id}
          rows={rows}
          aria-invalid={error ? true : props["aria-invalid"]}
          aria-describedby={describedBy}
          className={cn("field resize-y leading-6", error && "border-danger", className)}
        />
      </FieldShell>
    );
  },
);
Textarea.displayName = "Textarea";

type SelectProps = SelectHTMLAttributes<HTMLSelectElement> & FieldExtras;

const Select = forwardRef<HTMLSelectElement, SelectProps>(
  ({ className, label, error, hint, id, children, "aria-describedby": described, ...props }, ref) => {
    const { errorId, hintId, describedBy } = describe(id, error, hint, described);
    return (
      <FieldShell id={id} label={label} error={error} hint={hint} errorId={errorId} hintId={hintId}>
        <select
          {...props}
          ref={ref}
          id={id}
          aria-invalid={error ? true : props["aria-invalid"]}
          aria-describedby={describedBy}
          className={cn("field pr-9", error && "border-danger", className)}
        >
          {children}
        </select>
      </FieldShell>
    );
  },
);
Select.displayName = "Select";

export { Input, Select, Textarea };
