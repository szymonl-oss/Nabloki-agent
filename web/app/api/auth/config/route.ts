import { connection } from "next/server";
import { openSignupEnabled } from "@/lib/auth";

/** What the sign-up page offers: open sign-up (brand or agency) or invitations only. */
export async function GET() {
  await connection();
  return Response.json({ openSignup: await openSignupEnabled() }, { headers: { "Cache-Control": "no-store" } });
}
