import { requireWorkspace } from "@/lib/auth/access";
import { secretsEnabled } from "@/lib/crypto";
import { signedState } from "@/lib/integrations/oauth";
import { slackAuthorizeUrl, slackAvailable } from "@/lib/integrations/slack";

/** "Add to Slack": the agency picks a channel for notifications with approval buttons. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const locale = url.searchParams.get("locale") === "en" ? "en" : "pl";
  const access = await requireWorkspace(request);
  if (access instanceof Response) return access;
  if (!secretsEnabled()) return Response.json({ error: "secret_key_missing" }, { status: 409 });
  if (!slackAvailable()) return Response.json({ error: "slack_not_configured" }, { status: 409 });
  return Response.redirect(slackAuthorizeUrl(url.origin, signedState({ ws: access.workspace.id, client: null, user: access.user.id, locale })), 302);
}
