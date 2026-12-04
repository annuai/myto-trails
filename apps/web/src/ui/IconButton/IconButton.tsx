import type { ComponentProps } from "react";

export type IconButtonProps = Omit<ComponentProps<"button">, "aria-label" | "aria-pressed"> & { label: string; pressed?: boolean };

/** A square 44 px button showing only a picture. `label` names it for screen readers and the tooltip; `pressed` makes it a toggle. */
export function IconButton({ label, pressed, type = "button", title, className, children, ...rest }: IconButtonProps) {
  return (
    <button
      {...rest}
      type={type}
      aria-label={label}
      aria-pressed={pressed}
      title={title ?? label}
      // The pressed state draws a ring as well as a tint, so it does not rely on colour alone. No resting border or fill: callers add their own.
      className={`inline-flex size-11 shrink-0 items-center justify-center rounded-lg hover:bg-accent-subtle disabled:cursor-not-allowed disabled:opacity-60 aria-pressed:bg-accent-subtle aria-pressed:text-accent aria-pressed:inset-ring-2 aria-pressed:inset-ring-accent ${className ?? ""}`.trim()}
    >
      {children}
    </button>
  );
}
