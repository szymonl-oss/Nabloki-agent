import { recordClick } from "@/lib/tracking";

/** A creator's own link: count the click, then go on to the brand's page (with UTM tags). */
export async function GET(_request: Request, { params }: RouteContext<"/r/[code]">) {
  const { code } = await params;
  const target = /^[a-z0-9]{5,12}$/i.test(code) ? await recordClick(code) : null;
  if (!target) return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  return new Response(null, { status: 302, headers: { Location: target, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer-when-downgrade" } });
}
