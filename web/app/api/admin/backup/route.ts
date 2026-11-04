import { requireUser } from "@/lib/auth/access";
import { backupState, bucketConfig, seal, snapshot } from "@/lib/backup";
import { secretsEnabled } from "@/lib/crypto";

/** Platform admin: a full encrypted copy of the data to download (opens only with the app's secret key). */
export async function GET(request: Request) {
  const user = await requireUser(request);
  if (user instanceof Response) return user;
  if (user.role !== "admin") return Response.json({ error: "forbidden" }, { status: 403 });
  if (new URL(request.url).searchParams.get("status") === "1") {
    return Response.json({ automatic: Boolean(bucketConfig()), ...(await backupState()) }, { headers: { "Cache-Control": "no-store" } });
  }
  if (!secretsEnabled()) return Response.json({ error: "secret_key_missing" }, { status: 409 });
  const file = seal(await snapshot());
  return new Response(new Uint8Array(file), {
    headers: { "Content-Type": "application/octet-stream", "Content-Disposition": `attachment; filename="nabloki-${new Date().toISOString().slice(0, 10)}.nbk"`, "Cache-Control": "no-store" },
  });
}
