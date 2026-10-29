import { after } from "next/server";
import { z } from "zod";
import { createNewRun, fillGaps, isDemoMode } from "@/lib/agent/pipeline";
import { isRunning } from "@/lib/agent/schemas";
import { requireUser } from "@/lib/auth/access";
import { checkRateLimit, isPublicUrl, normalizeInputUrl } from "@/lib/guard";
import { listRunsByOwner } from "@/lib/store";

export const maxDuration = 300;

const schema = z.object({
  url: z.string().trim().min(3).max(500).transform(normalizeInputUrl).refine(isPublicUrl, "invalid_url"),
  brief: z.string().trim().max(4000).default(""),
  locale: z.enum(["pl", "en"]).default("pl"),
});

/** The signed-in person's campaigns, newest first. */
export async function GET(request: Request) {
  const user = await requireUser(request);
  if (user instanceof Response) return user;
  const runs = await listRunsByOwner(user.id);
  return Response.json(
    {
      runs: runs.map((r) => ({
        id: r.id,
        url: r.input.url,
        brand: r.brand?.name ?? null,
        status: r.status,
        working: isRunning(r.status),
        round: r.round,
        campaigns: r.campaigns.filter((c) => !c.archived).length,
        creators: r.creators.filter((c) => !c.archived).length,
        deals: r.outreach?.deals.length ?? 0,
        agreed: r.outreach?.deals.filter((d) => d.status === "agreed").length ?? 0,
        needsYou:
          r.outreach?.deals.filter((d) => d.status === "needs_you" || d.production?.task || d.messages.some((m) => m.status === "awaiting_approval")).length ?? 0,
        demo: r.demo,
        updatedAt: r.updatedAt,
      })),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: Request) {
  const user = await requireUser(request);
  if (user instanceof Response) return user;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid_url" }, { status: 400 });
  // Daily limit per account (real analyses cost API credits).
  if (!isDemoMode() && user.role !== "admin" && !checkRateLimit(new Request(request.url, { headers: { "x-real-ip": `user:${user.id}` } }))) {
    return Response.json({ error: "rate_limited" }, { status: 429 });
  }

  const run = await createNewRun({ ...parsed.data, ownerId: user.id });
  after(() => fillGaps(run.id));
  return Response.json({ id: run.id, demo: run.demo }, { status: 201 });
}
