import type { ComponentProps } from "react";

// Disabled buttons read as "not yet" (quiet outline, no glow), not as a pressed grey pill.
const styles = {
  primary:
    "bg-fg text-bg hover:bg-white shadow-[0_0_0_1px_rgb(255_255_255/0.1),0_8px_30px_-8px_rgb(139_92_246/0.6)] disabled:bg-white/[0.06] disabled:text-subtle disabled:shadow-none disabled:ring-1 disabled:ring-line",
  secondary: "border border-line-strong text-fg hover:bg-white/5 disabled:border-line disabled:text-subtle disabled:hover:bg-transparent",
};

export function buttonClass(variant: keyof typeof styles = "primary", extra = "") {
  return `inline-flex h-11 items-center justify-center gap-2 rounded-full px-5 text-[15px] font-medium transition-colors disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet ${styles[variant]} ${extra}`;
}

export function ButtonLink({
  variant = "primary",
  className = "",
  ...props
}: ComponentProps<"a"> & { variant?: keyof typeof styles }) {
  return <a className={buttonClass(variant, className)} {...props} />;
}
