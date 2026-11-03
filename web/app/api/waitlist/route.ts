import { z } from "zod";
import { contentLocale } from "@/lib/locale";
import { saveSignup } from "@/lib/waitlist";

const schema = z.object({
  email: z.email().max(254).transform((e) => e.toLowerCase()),
  brand: z.string().trim().max(120).default(""),
  role: z.enum(["brand", "agency", "other"]).default("brand"),
  locale: contentLocale(),
  website: z.string().optional(),
});

export async function POST(request: Request) {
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
