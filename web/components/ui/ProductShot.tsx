import Image from "next/image";

/**
 * Bump when the screenshots are retaken: a new folder means a new address, so no cache
 * (the browser's or the image optimizer's) keeps showing the old pictures.
 */
export const SCREENS_VERSION = 3;
export const screenSrc = (locale: string, name: string) => `/screens/${SCREENS_VERSION}/${locale}/${name}.webp`;

/**
 * A real screenshot of the app in a light browser frame. The pictures are made from demo
 * data by scripts/seed-screens.ts and live in public/screens/<version>/<locale>/.
 */
export function ProductShot({
  src,
  alt,
  width = 2560,
  height = 1600,
  priority = false,
  sizes = "(min-width: 1024px) 1100px, 100vw",
  className = "",
}: {
  src: string;
  alt: string;
  width?: number;
  height?: number;
  priority?: boolean;
  sizes?: string;
  className?: string;
}) {
  return (
    <figure className={`overflow-hidden rounded-2xl border border-line-strong bg-surface shadow-[0_40px_120px_-40px_rgb(139_92_246/0.55)] ${className}`}>
      <div className="flex items-center gap-1.5 border-b border-line bg-white/[0.02] px-4 py-2.5" aria-hidden>
        <span className="size-2.5 rounded-full bg-white/15" />
        <span className="size-2.5 rounded-full bg-white/15" />
        <span className="size-2.5 rounded-full bg-white/15" />
        <span className="ml-3 truncate rounded-md bg-white/[0.04] px-2 py-0.5 font-mono text-[11px] text-subtle">app.nabloki.com</span>
      </div>
      <Image src={src} alt={alt} width={width} height={height} sizes={sizes} priority={priority} className="block h-auto w-full" />
    </figure>
  );
}
