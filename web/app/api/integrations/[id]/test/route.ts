import { requireWorkspace } from "@/lib/auth/access";
import { getConnection, publicConnection, readSecret, updateConnection, type ShopifySecret } from "@/lib/integrations";
import { accountFromConnection } from "@/lib/integrations/accounts";
import { verifyMailAccount } from "@/lib/outreach/mailer";
import { verifyShopify } from "@/lib/production/shopify";
import { verifyShipping, type ShippingAccount } from "@/lib/shipping";

/** Checks a saved connection again and records the result. */
export async function POST(request: Request, { params }: RouteContext<"/api/integrations/[id]/test">) {
  const { id } = await params;
  const ws = await requireWorkspace(request);
  if (ws instanceof Response) return ws;
  const conn = await getConnection(id);
  if (!conn || conn.workspaceId !== ws.workspace.id) return Response.json({ error: "not_found" }, { status: 404 });
  let lastError: string | null = null;
  try {
    if (conn.kind === "mailbox") await verifyMailAccount(await accountFromConnection(conn));
    else if (conn.kind === "shopify") await verifyShopify(readSecret<ShopifySecret>(conn));
    else if (conn.kind === "shipping") await verifyShipping(readSecret<ShippingAccount>(conn));
  } catch (err) {
    lastError = (err as Error).message.slice(0, 200);
  }
  const next = await updateConnection(id, { status: lastError ? "error" : "ok", lastError, checkedAt: new Date().toISOString() });
  return Response.json({ connection: publicConnection(next!) });
}
