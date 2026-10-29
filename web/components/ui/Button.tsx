import type { ComponentProps } from "react";

const styles = {
  primary:
    "bg-fg text-bg hover:bg-white shadow-[0_0_0_1px_rgb(255_255_255/0.1),0_8px_30px_-8px_rgb(139_92_246/0.6)]",
  secondary: "border border-line-strong text-fg hover:bg-white/5",
};

export function buttonClass(variant: keyof typeof styles = "primary", extra = "") {
  return `inline-flex h-11 items-center justify-center gap-2 rounded-full px-5 text-[15px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet ${styles[variant]} ${extra}`;
}

export function ButtonLink({
  variant = "primary",
  className = "",
  ...props
}: ComponentProps<"a"> & { variant?: keyof typeof styles }) {
  return <a className={buttonClass(variant, className)} {...props} />;
}
