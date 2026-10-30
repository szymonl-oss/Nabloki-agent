import { reportError } from "@/lib/monitoring";
import { handleSlackInteraction, verifySlackRequest, type SlackInteraction } from "@/lib/integrations/slack";

/** Button clicks from Slack notifications (the app's Interactivity request URL). */
export async function POST(request: Request) {
  const body = await request.text();
  if (!verifySlackRequest(body, request.headers.get("x-slack-request-timestamp"), request.headers.get("x-slack-signature"))) {
    return Response.json({ error: "invalid_signature" }, { status: 401 });
  }
  let payload: SlackInteraction;
  try {
    payload = JSON.parse(new URLSearchParams(body).get("payload") ?? "");
  } catch {
    return Response.json({ error: "invalid_payload" }, { status: 400 });
  }
  try {
    await handleSlackInteraction(payload);
  } catch (err) {
    reportError(err, { where: "slack interaction" });
  }
  // Slack only needs a quick 200; the result is posted back through response_url.
  return new Response(null, { status: 200 });
}
