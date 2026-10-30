// The dashboard's "getting started" list, worked out from what the agency has
// actually done rather than from clicks.
import { listInvites, listUsers } from "../auth";
import { listConnections } from "../integrations";
import { mailerConfigured } from "../outreach/mailer";
import { listSharesByWorkspace } from "../share";
import { listRunsByWorkspace } from "../store";
import { DEFAULT_COLOR, listClients, type Workspace } from "./index";

export type Onboarding = {
  brand: boolean;
  client: boolean;
  mailbox: boolean;
  campaign: boolean;
  share: boolean;
  team: boolean;
  /** The owner finished or skipped the welcome steps. */
  welcomed: boolean;
  hidden: boolean;
};

export async function onboardingStatus(ws: Workspace): Promise<Onboarding> {
  const [clients, runs, shares, users, invites, connections] = await Promise.all([
    listClients(ws.id),
    listRunsByWorkspace(ws.id),
    listSharesByWorkspace(ws.id),
    listUsers(),
    listInvites(),
    listConnections(ws.id),
  ]);
  return {
    brand: ws.brandColor.toLowerCase() !== DEFAULT_COLOR || Boolean(ws.logoUrl),
    client: clients.length > 0,
    mailbox: connections.some((c) => c.kind === "mailbox") || mailerConfigured(),
    campaign: runs.length > 0,
    share: shares.length > 0,
    team: users.filter((u) => u.workspaceId === ws.id).length > 1 || invites.some((i) => i.workspaceId === ws.id),
    welcomed: Boolean(ws.onboardedAt),
    hidden: Boolean(ws.checklistHiddenAt),
  };
}
