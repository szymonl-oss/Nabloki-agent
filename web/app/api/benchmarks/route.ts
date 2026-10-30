import { requireWorkspace } from "@/lib/auth/access";
import { PLATFORMS, type Platform } from "@/lib/agent/schemas";
import { benchmarksFor, suggestedLimits } from "@/lib/benchmarks";

/** The agency's rates and results per creator tier (its own data, market estimate as fallback). */
export async function GET(request: Request) {
  const ws = await requireWorkspace(request);
  if (ws instanceof Response) return ws;
  const url = new URL(request.url);
  const currency = (url.searchParams.get("currency") ?? "PLN").toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) return Response.json({ error: "invalid_input" }, { status: 400 });
  const p = url.searchParams.get("platform");
  const platform = p && (PLATFORMS as readonly string[]).includes(p) ? (p as Platform) : null;
  const benchmarks = await benchmarksFor(ws.workspace.id, currency, platform);
  return Response.json({ benchmarks, limits: suggestedLimits(benchmarks) }, { headers: { "Cache-Control": "no-store" } });
}
