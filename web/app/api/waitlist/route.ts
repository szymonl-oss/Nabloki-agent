import { z } from "zod";
import { contentLocale } from "@/lib/locale";
import { saveSignup } from "@/lib/waitlist";
import { clientIp, rateLimit } from "@/lib/guard";

const schema = z.object({
  email: z.email().max(254).transform((e) => e.toLowerCase()),
  brand: z.string().trim().max(120).default(""),
  role: z.enum(["brand", "agency", "other"]).default("brand"),
  locale: contentLocale(),
  // A request for a sales call: who to talk to, how to reach them and when suits them.
  name: z.string().trim().max(120).default(""),
  phone: z
    .string()
    .trim()
    .max(40)
    .regex(/^[+\d\s()-]*$/)
    .default(""),
  preferred: z.enum(["morning", "afternoon", "any", ""]).default(""),
  website: z.string().optional(),
});

export async function POST(request: Request) {
  // A handful of requests per address and hour: the list can't be flooded.
  if (!(await rateLimit(`waitlist:${clientIp(request)}`, 5, 3_600_000))) return Response.json({ error: "too_many_attempts" }, { status: 429 });
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "invalid_json" }, { status: 400 });
  }

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "invalid_input" }, { status: 400 });
  }

  const { website, ...signup } = parsed.data;
  // Honeypot filled in: pretend it worked, store nothing.
  if (website) return Response.json({ ok: true });

  try {
    await saveSignup(signup);
  } catch (err) {
    console.error("waitlist: save failed", err);
    return Response.json({ error: "server_error" }, { status: 500 });
  }
  return Response.json({ ok: true });
}
