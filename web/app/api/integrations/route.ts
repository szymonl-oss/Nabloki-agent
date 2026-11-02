import { z } from "zod";
import { slackAvailable } from "@/lib/integrations/slack";
import { mailSlugFor, managedDomain, managedMailEnabled } from "@/lib/outreach/managed";
import { secretsEnabled, SecretKeyMissing } from "@/lib/crypto";
import { allowedMailHost, validShopDomain, validSlackWebhook } from "@/lib/integrations/guard";
import { requireScope } from "@/lib/integrations/access";
import { listConnections, publicConnection, saveConnection, type SmtpSecret } from "@/lib/integrations";
import { oauthAvailable } from "@/lib/integrations/oauth";
import { verifyMailAccount } from "@/lib/outreach/mailer";
import { verifyShopify } from "@/lib/production/shopify";

/** The client's connections and the agency's defaults (never the secrets). */
export async function GET(request: Request) {
  const clientId = new URL(request.url).searchParams.get("clientId");
  const access = await requireScope(request, clientId);
  if (access instanceof Response) return access;
  const all = await listConnections(access.workspace.id);
  return Response.json(
    {
      connections: all.filter((c) => c.clientId === clientId || c.clientId === null).map(publicConnection),
      oauth: { google: oauthAvailable("google"), microsoft: oauthAvailable("microsoft") },
      slack: slackAvailable(),
      // The platform's address the agent writes from when no mailbox is connected.
      managedAddress: managedMailEnabled() ? `${await mailSlugFor(access.workspace)}@${managedDomain()}` : null,
      secrets: secretsEnabled(),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

const port = z.coerce.number().int().min(1).max(65535);
const schema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("mailbox"),
    clientId: z.string().max(64).nullable(),
    smtpHost: z.string().trim().min(3).max(200),
    smtpPort: port,
    imapHost: z.string().trim().min(3).max(200),
    imapPort: port,
    user: z.string().trim().min(3).max(254),
    pass: z.string().min(1).max(500),
    from: z.string().trim().max(254).default(""),
  }),
  z.object({ kind: z.literal("shopify"), clientId: z.string().max(64).nullable(), domain: z.string().trim().toLowerCase().max(200), token: z.string().trim().min(10).max(200) }),
  z.object({ kind: z.literal("notify"), slackWebhook: z.string().trim().max(300).nullable(), email: z.email().max(254).nullable() }),
]);

/** Connects a mailbox (SMTP/IMAP), a Shopify store or notification targets, after a live check. */
export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid_input" }, { status: 400 });
  const input = parsed.data;
  const clientId = input.kind === "notify" ? null : input.clientId;
  const access = await requireScope(request, clientId);
  if (access instanceof Response) return access;
  if (!secretsEnabled()) return Response.json({ error: "secret_key_missing" }, { status: 409 });
  const workspaceId = access.workspace.id;

  try {
    if (input.kind === "mailbox") {
      if (!allowedMailHost(input.smtpHost) || !allowedMailHost(input.imapHost)) return Response.json({ error: "host_not_allowed" }, { status: 400 });
      const secret: SmtpSecret = { smtpHost: input.smtpHost, smtpPort: input.smtpPort, imapHost: input.imapHost, imapPort: input.imapPort, user: input.user, pass: input.pass, from: input.from || input.user };
      try {
        await verifyMailAccount({ host: secret.smtpHost, port: secret.smtpPort, imapHost: secret.imapHost, imapPort: secret.imapPort, user: secret.user, from: secret.from, auth: { pass: secret.pass } });
      } catch (err) {
        return Response.json({ error: "connection_failed", detail: (err as Error).message.slice(0, 200) }, { status: 400 });
      }
      const conn = await saveConnection({ workspaceId, clientId, kind: "mailbox", provider: "smtp", label: secret.from, secret });
      return Response.json({ connection: publicConnection(conn) }, { status: 201 });
    }
    if (input.kind === "shopify") {
      if (!validShopDomain(input.domain)) return Response.json({ error: "invalid_shop_domain" }, { status: 400 });
      let name: string;
      try {
        name = await verifyShopify({ domain: input.domain, token: input.token });
      } catch (err) {
        return Response.json({ error: "connection_failed", detail: (err as Error).message.slice(0, 200) }, { status: 400 });
      }
      const conn = await saveConnection({ workspaceId, clientId, kind: "shopify", provider: "shopify", label: `${name} (${input.domain})`, secret: { domain: input.domain, token: input.token } });
      return Response.json({ connection: publicConnection(conn) }, { status: 201 });
    }
    if (input.slackWebhook && !validSlackWebhook(input.slackWebhook)) return Response.json({ error: "invalid_slack_webhook" }, { status: 400 });
    const conn = await saveConnection({
      workspaceId,
      clientId: null,
      kind: "notify",
      provider: "slack",
      label: [input.slackWebhook ? "Slack" : null, input.email].filter(Boolean).join(" + ") || "—",
      secret: { slackWebhook: input.slackWebhook || null, email: input.email || null },
    });
    return Response.json({ connection: publicConnection(conn) }, { status: 201 });
  } catch (err) {
    if (err instanceof SecretKeyMissing) return Response.json({ error: "secret_key_missing" }, { status: 409 });
    throw err;
  }
}
