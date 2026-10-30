import { secretsEnabled } from "@/lib/crypto";
import { requireScope } from "@/lib/integrations/access";
import { authorizeUrl, oauthAvailable, type OAuthProvider } from "@/lib/integrations/oauth";

/** Sends the person to Google/Microsoft to allow the mailbox. */
export async function GET(request: Request, { params }: RouteContext<"/api/integrations/oauth/[provider]/start">) {
  const { provider } = await params;
  if (provider !== "google" && provider !== "microsoft") return Response.json({ error: "not_found" }, { status: 404 });
  const url = new URL(request.url);
  const clientId = url.searchParams.get("clientId");
  const locale = url.searchParams.get("locale") === "en" ? "en" : "pl";
  const access = await requireScope(request, clientId);
  if (access instanceof Response) return access;
  if (!secretsEnabled()) return Response.json({ error: "secret_key_missing" }, { status: 409 });
  if (!oauthAvailable(provider as OAuthProvider)) return Response.json({ error: "oauth_not_configured" }, { status: 409 });
  return Response.redirect(authorizeUrl(provider as OAuthProvider, url.origin, { ws: access.workspace.id, client: clientId, user: access.user.id, locale }), 302);
}
