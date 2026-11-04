// Agencies (workspaces) and their clients. A person belongs to one workspace,
// recorded on the account (lib/auth); members are the accounts that point to it.
import { randomBytes } from "node:crypto";
import type { Billing } from "../billing";
import type { OutreachSettings } from "../outreach/schemas";
import { kvGet, kvList, kvSet } from "../kv";

export type Workspace = {
  id: string;
  name: string;
  /** Accent colour for the client-facing share page, #rrggbb. */
  brandColor: string;
  logoUrl: string | null;
  createdAt: string;
  /** The owner finished or skipped the welcome steps. */
  onboardedAt?: string | null;
  /** The "getting started" list on the dashboard was hidden. */
  checklistHiddenAt?: string | null;
  /** Plan, trial and Stripe ids (lib/billing). */
  billing?: Billing;
  /** A brand runs its own campaigns (one client: itself); an agency runs many clients. Unset = agency. */
  kind?: WorkspaceKind;
  /** Signed up on its own: nothing goes out until the owner confirms their email. */
  unverified?: boolean;
  /** Stopped by a platform admin (abuse): read-only, nothing goes out. */
  suspendedAt?: string | null;
  /** Minutes a day the person has for Nabloki: the agent paces new conversations to fit (lib/capacity). */
  timeBudgetMin?: number;
  /** IANA time zone (e.g. "America/New_York"): the morning review comes at 7:00 local time. */
  timeZone?: string;
  /** Who else approves: agreements (e.g. the legal team), fees above an amount (e.g. a manager). Copied to every campaign. */
  approvals?: { contract?: string | null; spend?: { above: number; currency: string; by: string } | null };
  /** Monthly AI cost limit in $ set by the platform admin (else NABLOKI_AI_BUDGET_USD; 0 = none). */
  aiBudgetUsd?: number | null;
  /** Away until this day: the agent starts no new conversations and sends no reminders. */
  away?: { until: string; since: string } | null;
};

export type WorkspaceKind = "brand" | "agency";
export const workspaceKind = (ws: Pick<Workspace, "kind"> | null | undefined): WorkspaceKind => ws?.kind ?? "agency";
/** Whether the account is on holiday right now (until the end of the chosen day). */
export const isAway = (ws: Pick<Workspace, "away"> | null | undefined, now = Date.now()) => Boolean(ws?.away && now < Date.parse(`${ws.away.until}T23:59:59`));

export type Client = {
  id: string;
  workspaceId: string;
  name: string;
  url: string;
  brief: string;
  /** Default limits for this client's negotiator (fees, autonomy…). */
  settings: OutreachSettings | null;
  /** Approved creator drafts go to the client (share link) before the creator hears back. */
  requireClientContentApproval?: boolean;
  /** The client approves creators (👍 on the share page) before the agent writes to them. */
  requireClientCreatorApproval?: boolean;
  /** Where the weekly report goes, and when it last went. */
  reportEmail?: string | null;
  lastWeeklyReportAt?: string | null;
  createdAt: string;
  updatedAt: string;
};

const id = () => randomBytes(9).toString("base64url");

export const DEFAULT_COLOR = "#8b5cf6";

export async function createWorkspace(name: string, opts: { kind?: WorkspaceKind; unverified?: boolean } = {}): Promise<Workspace> {
  const ws: Workspace = {
    id: id(),
    name: name.trim().slice(0, 120) || "Agencja",
    brandColor: DEFAULT_COLOR,
    logoUrl: null,
    createdAt: new Date().toISOString(),
    ...(opts.kind ? { kind: opts.kind } : {}),
    ...(opts.unverified ? { unverified: true } : {}),
  };
  await kvSet("workspaces", ws.id, ws);
  return ws;
}

export const getWorkspace = (wsId: string) => kvGet<Workspace>("workspaces", wsId);

export async function updateWorkspace(
  wsId: string,
  patch: Partial<Pick<Workspace, "name" | "brandColor" | "logoUrl" | "onboardedAt" | "checklistHiddenAt" | "billing" | "unverified" | "suspendedAt" | "timeBudgetMin" | "timeZone" | "approvals" | "aiBudgetUsd" | "away">>,
) {
  const ws = await getWorkspace(wsId);
  if (!ws) return null;
  const next = { ...ws, ...patch };
  await kvSet("workspaces", ws.id, next);
  return next;
}

export async function createClient(input: { workspaceId: string; name: string; url: string; brief?: string }): Promise<Client> {
  const now = new Date().toISOString();
  const client: Client = {
    id: id(),
    workspaceId: input.workspaceId,
    name: input.name.trim().slice(0, 120),
    url: input.url,
    brief: (input.brief ?? "").slice(0, 4000),
    settings: null,
    createdAt: now,
    updatedAt: now,
  };
  await kvSet("clients", client.id, client);
  return client;
}

export const getClient = (clientId: string) => kvGet<Client>("clients", clientId);

export async function listClients(workspaceId: string) {
  return (await kvList<Client>("clients")).filter((c) => c.workspaceId === workspaceId).sort((a, b) => a.name.localeCompare(b.name));
}

export async function updateClient(clientId: string, patch: Partial<Pick<Client, "name" | "url" | "brief" | "settings" | "requireClientContentApproval" | "requireClientCreatorApproval" | "reportEmail" | "lastWeeklyReportAt">>) {
  const c = await getClient(clientId);
  if (!c) return null;
  const next = { ...c, ...patch, updatedAt: new Date().toISOString() };
  await kvSet("clients", c.id, next);
  return next;
}

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return url.toLowerCase();
  }
};

/** The workspace's client for a website, created on first use. */
export async function clientForUrl(workspaceId: string, url: string, name?: string) {
  const host = hostOf(url);
  const existing = (await listClients(workspaceId)).find((c) => hostOf(c.url) === host);
  return existing ?? createClient({ workspaceId, name: name || host, url });
}
