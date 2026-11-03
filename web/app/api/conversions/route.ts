import { z } from "zod";
import { rateLimit } from "@/lib/guard";
import { CONVERSION_TYPES, recordConversion, workspaceForKey } from "@/lib/tracking";

const schema = z.object({
  /** The creator's code: the `nbk` parameter the link added to the brand's page. */
  ref: z.string().trim().toLowerCase().regex(/^[a-z0-9]{5,12}$/),
  type: z.enum(CONVERSION_TYPES).default("signup"),
  value: z.number().min(0).max(1_000_000).nullable().optional(),
  /** The brand's own id of the sign-up or order, so a repeated call counts once. */
  id: z.string().trim().max(120).nullable().optional(),
});

/**
 * The brand's site reports a sign-up, booking, install or purchase that came from a
 * creator's link: `Authorization: Bearer <key>` (Settings → "Sign-ups from creators").
 */
export async function POST(request: Request) {
  const key = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim() ?? "";
  const workspaceId = key ? await workspaceForKey(key) : null;
  if (!workspaceId) return Response.json({ error: "unauthorized" }, { status: 401 });
  if (!(await rateLimit(`conv:${workspaceId}`, 20_000))) return Response.json({ error: "rate_limited" }, { status: 429 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid_input" }, { status: 400 });
  const result = await recordConversion({ workspaceId, code: parsed.data.ref, type: parsed.data.type, value: parsed.data.value ?? null, id: parsed.data.id ?? null });
  if (result === "unknown") return Response.json({ error: "unknown_ref" }, { status: 404 });
  return Response.json({ ok: true, duplicate: result === "duplicate" });
}
