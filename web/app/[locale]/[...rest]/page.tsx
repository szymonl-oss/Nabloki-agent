import { notFound } from "next/navigation";

// Any address under a language that isn't a page: Nabloki's own "not found" (app/[locale]/not-found.tsx).
export default function CatchAll() {
  notFound();
}
