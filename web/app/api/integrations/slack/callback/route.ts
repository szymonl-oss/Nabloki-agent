import { currentUser } from "@/lib/auth";
import { connectionFor, readSecret, saveConnection, type NotifySecret } from "@/lib/integrations";
import { readState } from "@/lib/integrations/oauth";
import { exchangeSlackCode } from "@/lib/integrations/slack";
import { backToIntegrations, localeOf, signInFirst } from "@/lib/integrations/back";

/** Slack sends the person back with a code; we keep the encrypted bot token and the channel's webhook. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const user = await currentUser(request);
  const state = user ? readState(url.searchParams.get("state"), user.id) : null;
  if (!user) return signInFirst(request, localeOf(request));
  if (!state || user.workspaceId !== state.ws) return backToIntegrations(request, { locale: localeOf(request, state?.locale), result: "expired" });
  const back = (result: string) => `${url.origin}/${state.locale}/app/team?integration=${result}`;
  const code = url.searchParams.get("code");
  if (!code) return Response.redirect(back("cancelled"), 302);
  try {
    const { webhook, ...app } = await exchangeSlackCode(code, url.origin);
    // Keep the notification email the agency may already have set.
    const existing = await connectionFor(state.ws, undefined, "notify");
    const previous = existing ? readSecret<NotifySecret>(existing) : null;
    const secret: NotifySecret = { slackWebhook: webhook, email: previous?.email ?? null, slackApp: app };
    await saveConnection({ workspaceId: state.ws, clientId: null, kind: "notify", provider: "slack_app", label: `Slack · ${app.channel} (${app.teamName})${secret.email ? ` · ${secret.email}` : ""}`, secret });
    return Response.redirect(back("connected"), 302);
  } catch (err) {
    console.error("slack oauth failed", err);
    return Response.redirect(back("failed"), 302);
  }
}
