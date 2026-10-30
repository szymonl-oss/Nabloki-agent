import { currentUser } from "@/lib/auth";
import { getClient } from "@/lib/workspace";
import { saveConnection } from "@/lib/integrations";
import { exchangeCode, readState, type OAuthProvider } from "@/lib/integrations/oauth";

/** Google/Microsoft send the person back here with a code; we keep only the encrypted refresh token. */
export async function GET(request: Request, { params }: RouteContext<"/api/integrations/oauth/[provider]/callback">) {
  const { provider } = await params;
  if (provider !== "google" && provider !== "microsoft") return Response.json({ error: "not_found" }, { status: 404 });
  const url = new URL(request.url);
  const user = await currentUser(request);
  const state = user ? readState(url.searchParams.get("state"), user.id) : null;
  if (!user || !state || user.workspaceId !== state.ws) return Response.json({ error: "invalid_state" }, { status: 400 });
  if (state.client) {
    const client = await getClient(state.client);
    if (!client || client.workspaceId !== state.ws) return Response.json({ error: "invalid_state" }, { status: 400 });
  }
  const back = (result: string) => `${url.origin}/${state.locale}/app/${state.client ? `c/${state.client}` : "team"}?integration=${result}`;
  const code = url.searchParams.get("code");
  if (!code) return Response.redirect(back("cancelled"), 302);
  try {
    const secret = await exchangeCode(provider as OAuthProvider, code, url.origin);
    await saveConnection({ workspaceId: state.ws, clientId: state.client, kind: "mailbox", provider: provider as OAuthProvider, label: secret.email, secret });
    return Response.redirect(back("connected"), 302);
  } catch (err) {
    console.error(`oauth ${provider} failed`, err);
    return Response.redirect(back("failed"), 302);
  }
}
