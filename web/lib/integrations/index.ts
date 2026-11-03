// Accounts an agency connects for itself (defaults) or for one client: the mailbox the
// negotiator writes from, the client's Shopify store and where notifications go.
// Secrets are stored encrypted (lib/crypto) and never returned by the API.
import { randomBytes } from "node:crypto";
import { decryptJson, encryptJson } from "../crypto";
import { kvDelete, kvGet, kvList, kvSet } from "../kv";

export type ConnectionKind = "mailbox" | "shopify" | "notify" | "shipping";
export type Provider = "google" | "microsoft" | "smtp" | "shopify" | "slack" | "slack_app" | "easypost";

export type SmtpSecret = { smtpHost: string; smtpPort: number; imapHost: string; imapPort: number; user: string; pass: string; from: string };
export type OAuthSecret = { email: string; refreshToken: string; accessToken: string | null; expiresAt: number };
export type ShopifySecret = { domain: string; token: string };
export type SlackApp = { botToken: string; teamId: string; teamName: string; channel: string; channelId: string };
/** `slackApp`: installed through "Add to Slack", so notifications get approval buttons. */
export type NotifySecret = { slackWebhook: string | null; email: string | null; slackApp?: SlackApp | null };

export type Connection = {
  id: string;
  workspaceId: string;
  /** null: the agency's default, used by clients without their own. */
  clientId: string | null;
  kind: ConnectionKind;
  provider: Provider;
  /** What people see: the mailbox address, the store domain… */
  label: string;
  secret: string;
  status: "ok" | "error";
  lastError: string | null;
  checkedAt: string | null;
  createdAt: string;
};

export type PublicConnection = Omit<Connection, "secret" | "workspaceId">;

const COLLECTION = "connections";

export function publicConnection(conn: Connection): PublicConnection {
  const { id, clientId, kind, provider, label, status, lastError, checkedAt, createdAt } = conn;
  return { id, clientId, kind, provider, label, status, lastError, checkedAt, createdAt };
}

export async function saveConnection(input: {
  workspaceId: string;
  clientId: string | null;
  kind: ConnectionKind;
  provider: Provider;
  label: string;
  secret: unknown;
  status?: Connection["status"];
  lastError?: string | null;
}): Promise<Connection> {
  // One connection of each kind per client (or per agency default): a new one replaces the old.
  const existing = (await listConnections(input.workspaceId)).find((c) => c.clientId === input.clientId && c.kind === input.kind);
  const now = new Date().toISOString();
  const conn: Connection = {
    id: existing?.id ?? randomBytes(9).toString("base64url"),
    workspaceId: input.workspaceId,
    clientId: input.clientId,
    kind: input.kind,
    provider: input.provider,
    label: input.label.slice(0, 200),
    secret: encryptJson(input.secret),
    status: input.status ?? "ok",
    lastError: input.lastError ?? null,
    checkedAt: now,
    createdAt: existing?.createdAt ?? now,
  };
  await kvSet(COLLECTION, conn.id, conn);
  return conn;
}

export const getConnection = (id: string) => kvGet<Connection>(COLLECTION, id);

export async function listConnections(workspaceId: string) {
  return (await kvList<Connection>(COLLECTION)).filter((c) => c.workspaceId === workspaceId);
}

export async function updateConnection(id: string, patch: Partial<Pick<Connection, "status" | "lastError" | "checkedAt">> & { secretValue?: unknown }) {
  const conn = await getConnection(id);
  if (!conn) return null;
  const { secretValue, ...rest } = patch;
  const next: Connection = { ...conn, ...rest, ...(secretValue !== undefined ? { secret: encryptJson(secretValue) } : {}) };
  await kvSet(COLLECTION, id, next);
  return next;
}

export const deleteConnection = (id: string) => kvDelete(COLLECTION, id);

export const readSecret = <T>(conn: Connection) => decryptJson<T>(conn.secret);

/** The client's own connection of a kind, else the agency's default. */
export async function connectionFor(workspaceId: string | undefined, clientId: string | undefined, kind: ConnectionKind) {
  if (!workspaceId) return null;
  const all = (await listConnections(workspaceId)).filter((c) => c.kind === kind);
  return all.find((c) => clientId && c.clientId === clientId) ?? all.find((c) => c.clientId === null) ?? null;
}
