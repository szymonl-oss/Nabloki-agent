import { Reveal } from "./Reveal";

export function SectionHeading({
  eyebrow,
  title,
  subtitle,
  align = "center",
}: {
  eyebrow: string;
  title: string;
  subtitle?: string;
  align?: "center" | "left";
}) {
  const alignment = align === "center" ? "mx-auto text-center items-center" : "items-start";
  return (
    <Reveal className={`flex max-w-3xl flex-col gap-5 ${alignment}`}>
      <span className="eyebrow">{eyebrow}</span>
      <h2 className="display text-balance text-[clamp(36px,5.5vw,64px)]">{title}</h2>
      {subtitle ? <p className="max-w-xl text-pretty text-lg text-muted">{subtitle}</p> : null}
    </Reveal>
  );
}
