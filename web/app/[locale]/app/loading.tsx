// While a page of the app loads: the outline of a page instead of an empty screen.
export default function Loading() {
  return (
    <div aria-busy className="mx-auto flex w-full max-w-5xl flex-col gap-4 px-4 py-10 sm:px-8">
      <div className="h-4 w-32 animate-pulse rounded bg-white/[0.06]" />
      <div className="h-10 w-72 animate-pulse rounded-lg bg-white/[0.06]" />
      <div className="mt-4 h-40 animate-pulse rounded-[var(--card-radius)] bg-white/[0.03]" />
      <div className="h-40 animate-pulse rounded-[var(--card-radius)] bg-white/[0.03]" />
    </div>
  );
}
