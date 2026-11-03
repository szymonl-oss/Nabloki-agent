// Which mailbox, store and notification targets a campaign uses: the client's own
// connection, else the agency's default, else the installation's environment variables.
import type { Run } from "../agent/schemas";
import { envMailAccount, type MailAccount } from "../outreach/mailer";
import { managedAccount, managedMailEnabled } from "../outreach/managed";
import { envShopifyAccount, type ShopifyAccount } from "../production/shopify";
import { connectionFor, readSecret, updateConnection, type Connection, type NotifySecret, type OAuthSecret, type ShopifySecret, type SmtpSecret } from "./index";
import type { ShippingAccount } from "../shipping";
import { freshToken, oauthMailAccount, type OAuthProvider } from "./oauth";

export async function accountFromConnection(conn: Connection): Promise<MailAccount> {
  if (conn.provider === "smtp") {
    const s = readSecret<SmtpSecret>(conn);
    return { host: s.smtpHost, port: s.smtpPort, imapHost: s.imapHost, imapPort: s.imapPort, user: s.user, from: s.from || s.user, auth: { pass: s.pass } };
  }
  const provider = conn.provider as OAuthProvider;
  try {
    const { secret, changed } = await freshToken(provider, readSecret<OAuthSecret>(conn));
    if (changed) await updateConnection(conn.id, { secretValue: secret, status: "ok", lastError: null, checkedAt: new Date().toISOString() });
    return oauthMailAccount(provider, secret);
  } catch (err) {
    // A revoked or expired grant: show it on the integration so someone reconnects.
    await updateConnection(conn.id, { status: "error", lastError: (err as Error).message, checkedAt: new Date().toISOString() });
    throw err;
  }
}

/** The client's own mailbox, else the agency's, else the platform's managed one, else the installation's. */
export async function mailboxFor(run: Pick<Run, "workspaceId" | "clientId">): Promise<MailAccount | null> {
  const conn = await connectionFor(run.workspaceId, run.clientId, "mailbox");
  if (conn) return accountFromConnection(conn);
  return (await managedAccount(run.workspaceId)) ?? envMailAccount();
}

/** Whether the campaign has a mailbox at all, without refreshing tokens. */
export async function hasMailbox(run: Pick<Run, "workspaceId" | "clientId">) {
  return Boolean((await connectionFor(run.workspaceId, run.clientId, "mailbox")) || (managedMailEnabled() && run.workspaceId) || envMailAccount());
}

export async function shopifyFor(run: Pick<Run, "workspaceId" | "clientId">): Promise<ShopifyAccount | null> {
  const conn = await connectionFor(run.workspaceId, run.clientId, "shopify");
  return conn ? readSecret<ShopifySecret>(conn) : envShopifyAccount();
}

/** Where the agency wants "needs you" notifications; null means the environment defaults. */
export async function notifyTargets(run: Pick<Run, "workspaceId">): Promise<NotifySecret | null> {
  const conn = await connectionFor(run.workspaceId, undefined, "notify");
  return conn ? readSecret<NotifySecret>(conn) : null;
}

/** The carrier account parcels go out with (client's own, else the agency's); null: ship by hand. */
export async function shippingFor(run: Pick<Run, "workspaceId" | "clientId">): Promise<ShippingAccount | null> {
  const conn = await connectionFor(run.workspaceId, run.clientId, "shipping");
  return conn ? readSecret<ShippingAccount>(conn) : null;
}
