import Image from "next/image";

/**
 * A phone with the real Today screen and, on top, the notification the agent sends when a
 * decision waits: the person approves or stops it without opening the app. Decorative next to
 * the big screenshot, so it's hidden from screen readers (the hero text says the same).
 */
export function PhoneShot({
  src,
  push,
  className = "",
}: {
  src: string;
  push: { app: string; time: string; title: string; body: string; approve: string; decline: string };
  className?: string;
}) {
  return (
    <div aria-hidden className={`w-[230px] rounded-[38px] border border-white/15 bg-black p-2 shadow-[0_40px_100px_-30px_rgb(0_0_0/0.9),0_0_0_1px_rgb(139_92_246/0.25)] ${className}`}>
      <div className="relative overflow-hidden rounded-[30px]">
        <Image src={src} alt="" width={780} height={1688} sizes="230px" className="block h-auto w-full" />
        {/* The notification, as the phone shows it. */}
        <div className="absolute inset-x-2 top-3 rounded-2xl border border-white/10 bg-[rgb(28_28_32/0.92)] p-3 text-left shadow-xl backdrop-blur">
          <div className="flex items-center gap-1.5 text-[10px] text-white/60">
            <span className="size-3 rounded-[4px] bg-[image:var(--accent-gradient)]" />
            <span className="font-medium uppercase tracking-wide">{push.app}</span>
            <span className="ml-auto">{push.time}</span>
          </div>
          <p className="mt-1.5 text-[12px] font-semibold leading-snug text-white">{push.title}</p>
          <p className="mt-0.5 text-[11px] leading-snug text-white/75">{push.body}</p>
          <div className="mt-2.5 grid grid-cols-2 gap-1.5 text-[11px] font-medium">
            <span className="rounded-lg bg-white/90 py-1.5 text-center text-black">{push.approve}</span>
            <span className="rounded-lg bg-white/10 py-1.5 text-center text-white">{push.decline}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
