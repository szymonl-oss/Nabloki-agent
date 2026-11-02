import { z } from "zod";
import { AuthError, tooManyAttempts, verifyEmail } from "@/lib/auth";
import { clientIp } from "@/lib/guard";

const schema = z.object({ token: z.string().min(20).max(100) });

/** The link from the confirmation email: confirms the address and unlocks the account. */
export async function POST(request: Request) {
  if (tooManyAttempts(`verify:${clientIp(request)}`, 20)) return Response.json({ error: "too_many_attempts" }, { status: 429 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "verify_invalid" }, { status: 400 });
  try {
    const user = await verifyEmail(parsed.data.token);
    return Response.json({ verified: true, email: user.email });
  } catch (err) {
    if (err instanceof AuthError) return Response.json({ error: err.message }, { status: 400 });
    throw err;
  }
}
