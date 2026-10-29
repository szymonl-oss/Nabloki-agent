import { after } from "next/server";
import { z } from "zod";
import { createNewRun, fillGaps, isDemoMode } from "@/lib/agent/pipeline";
import { checkAccess, checkRateLimit, isPublicUrl, normalizeInputUrl } from "@/lib/guard";

export const maxDuration = 300;

const schema = z.object({
  url: z.string().trim().min(3).max(500).transform(normalizeInputUrl).refine(isPublicUrl, "invalid_url"),
  brief: z.string().trim().max(4000).default(""),
  locale: z.enum(["pl", "en"]).default("pl"),
  accessCode: z.string().optional(),
});

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "invalid_json" }, { status: 400 });
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return Response.json({ error: "invalid_url" }, { status: 400 });

  const { accessCode, ...input } = parsed.data;
  const headers = new Headers(request.headers);
  if (accessCode) headers.set("x-access-code", accessCode);
  if (checkAccess(new Request(request.url, { headers })) !== "ok") {
    return Response.json({ error: "code_required" }, { status: 401 });
  }
  if (!isDemoMode() && !checkRateLimit(request)) {
    return Response.json({ error: "rate_limited" }, { status: 429 });
  }

  const run = await createNewRun(input);
  after(() => fillGaps(run.id));

  const response = Response.json({ id: run.id, demo: run.demo }, { status: 201 });
  if (accessCode) {
    response.headers.append(
      "Set-Cookie",
      `nabloki_access=${encodeURIComponent(accessCode)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000`,
    );
  }
  return response;
}
