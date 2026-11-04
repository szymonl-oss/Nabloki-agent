export function LogoMark({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 26 26" aria-hidden="true">
      <defs>
        <linearGradient id="nabloki-mark" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#8b5cf6" />
          <stop offset="1" stopColor="#ff7a59" />
        </linearGradient>
      </defs>
      <rect x="1" y="14" width="11" height="11" rx="3" fill="url(#nabloki-mark)" />
      <rect x="14" y="14" width="11" height="11" rx="3" fill="#f5f5f4" opacity="0.9" />
      <rect x="7.5" y="1" width="11" height="11" rx="3" fill="#f5f5f4" opacity="0.5" />
    </svg>
  );
}

export function Logo() {
  return (
    <span className="inline-flex items-center gap-2.5">
      <LogoMark />
      <span className="text-[17px] font-semibold tracking-[-0.01em]">Nabloki</span>
    </span>
  );
}
