/** Why the pre-send check held a message: shown above it, so the person knows what to look at. */
export function HeldFor({ reasons, title, className = "" }: { reasons: string[]; title: string; className?: string }) {
  return (
    <div role="note" className={`rounded-xl border border-coral/30 bg-coral/[0.06] px-3 py-2.5 text-sm ${className}`}>
      <p className="eyebrow text-[10px] !text-coral">{title}</p>
      <ul className="mt-1 flex list-disc flex-col gap-0.5 pl-4 text-fg/90">
        {reasons.map((r) => (
          <li key={r}>{r}</li>
        ))}
      </ul>
    </div>
  );
}
