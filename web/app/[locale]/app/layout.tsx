import { AppHeader } from "@/components/app/AppHeader";

export default function AppLayout({ children }: LayoutProps<"/[locale]/app">) {
  return (
    <>
      <AppHeader />
      <main className="relative px-4 pt-10 pb-16">
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[520px] bg-[radial-gradient(ellipse_at_top,rgb(139_92_246/0.22),transparent_65%)]" />
        {children}
      </main>
    </>
  );
}
