import { secretsEnabled } from "@/lib/crypto";
import { backToIntegrations, signInFirst } from "@/lib/integrations/back";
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
  // A full-page step: answer with a page, not JSON.
  if (access instanceof Response) return access.status === 401 ? signInFirst(request, locale, clientId) : backToIntegrations(request, { locale, clientId: null, result: "failed" });
  if (!secretsEnabled() || !oauthAvailable(provider as OAuthProvider)) return backToIntegrations(request, { locale, clientId, result: "unavailable" });
  return Response.redirect(authorizeUrl(provider as OAuthProvider, url.origin, { ws: access.workspace.id, client: clientId, user: access.user.id, locale }), 302);
}
