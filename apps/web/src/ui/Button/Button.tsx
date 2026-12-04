import type { ComponentProps } from "react";

export type ButtonVariant = "primary" | "secondary" | "tertiary" | "destructive";
export type ButtonSize = "sm" | "md" | "lg";

const variants: Record<ButtonVariant, string> = {
  primary: "bg-accent text-white hover:bg-accent-hover",
  secondary: "border border-foreground hover:bg-accent-subtle",
  tertiary: "text-accent underline underline-offset-4 hover:bg-accent-subtle",
  destructive: "bg-status-stop text-white hover:opacity-90",
};

// No size goes under min-h-11 (44 px): the smaller ones narrow the padding only, so every size stays easy to tap.
const sizes: Record<ButtonSize, string> = { sm: "min-h-11 px-3", md: "min-h-11 px-4", lg: "min-h-12 px-5" };

/** The button look on its own, for links that should look like buttons. */
export function buttonClass(variant: ButtonVariant, size: ButtonSize = "lg"): string {
  return `inline-flex items-center justify-center gap-2 rounded-lg text-sm font-medium disabled:cursor-not-allowed disabled:opacity-60 ${sizes[size]} ${variants[variant]}`;
}

export type ButtonProps = ComponentProps<"button"> & { variant: ButtonVariant; size?: ButtonSize; loading?: boolean };

/** A button. While loading it keeps its label, shows a spinner and cannot be pressed twice. */
export function Button({ variant, size, loading = false, type = "button", disabled, className, children, ...rest }: ButtonProps) {
  return (
    // type="button" by default: the HTML default is "submit", which would send a surrounding form by accident.
    <button {...rest} type={type} disabled={disabled || loading} aria-busy={loading || undefined} className={`${buttonClass(variant, size)} ${className ?? ""}`.trim()}>
      {loading ? (
        <svg data-testid="button-spinner" aria-hidden="true" viewBox="0 0 24 24" className="size-4 shrink-0 animate-spin">
          <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="3" opacity="0.25" />
          <path d="M21 12a9 9 0 0 0-9-9" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
        </svg>
      ) : null}
      {children}
    </button>
  );
}
