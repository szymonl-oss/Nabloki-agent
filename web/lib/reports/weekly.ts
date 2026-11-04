// The weekly report for an agency's clients: where each campaign is and what it brought, with
// a link to the results page. The agent prepares it; a person sends all of them with one click.
import type { User } from "../auth";
import type { Run } from "../agent/schemas";
import { mailerConfigured, sendMail } from "../outreach/mailer";
import { createShare, shareUrl } from "../share";
import { siteUrl } from "../site";
import { listRunsByWorkspace } from "../store";
import { campaignEffect, campaignProgress } from "../today";
import { listClients, updateClient, type Client, type Workspace } from "../workspace";

const WEEK = 6 * 24 * 3600_000; // due again after six days, so a Monday habit can slip a day

export type WeeklyDue = { clientId: string; name: string; email: string; campaigns: { runId: string; name: string }[] };

const campaignName = (r: Run) => r.campaigns.find((c) => !c.archived)?.name ?? r.brand?.name ?? r.input.url;

/** Clients with an address, a campaign in progress, and no report in the last six days. */
export function dueClients(clients: Client[], runs: Run[], now = Date.now()): WeeklyDue[] {
  return clients
    .filter((c) => c.reportEmail && (!c.lastWeeklyReportAt || now - Date.parse(c.lastWeeklyReportAt) >= WEEK))
    .map((c) => ({ clientId: c.id, name: c.name, email: c.reportEmail!, campaigns: runs.filter((r) => r.clientId === c.id && r.outreach).map((r) => ({ runId: r.id, name: campaignName(r) })) }))
    .filter((c) => c.campaigns.length > 0);
}

/** The email itself: one paragraph per campaign, numbers computed in code, a link to see more. */
export function weeklyText(input: { client: string; agency: string; locale: "pl" | "en"; campaigns: { run: Run; link: string }[] }) {
  const pl = input.locale === "pl";
  const parts = input.campaigns.map(({ run, link }) => {
    const effect = campaignEffect(run, input.locale, { cost: false });
    return [`${campaignName(run)}`, campaignProgress(run, input.locale).sentence, effect ?? (pl ? "Wyniki pojawią się po pierwszych publikacjach." : "Results will show after the first publications."), `${pl ? "Szczegóły i wyniki" : "Details and results"}: ${link}`].join("\n");
  });
  return {
    subject: pl ? `${input.client}: raport tygodniowy kampanii` : `${input.client}: weekly campaign report`,
    text: [pl ? "Dzień dobry," : "Hello,", pl ? `oto podsumowanie tygodnia w kampaniach ${input.client}:` : `here's the week in ${input.client}'s campaigns:`, ...parts, pl ? `Pozdrawiamy,\n${input.agency}` : `Best regards,\n${input.agency}`].join("\n\n"),
  };
}

export async function weeklyDue(workspaceId: string) {
  const [clients, runs] = await Promise.all([listClients(workspaceId), listRunsByWorkspace(workspaceId)]);
  return { due: dueClients(clients, runs), canSend: mailerConfigured() };
}

/** Sends every due report; each campaign gets a fresh read-only results link (prices hidden). */
export async function sendWeeklyReports(ws: Workspace, user: User, locale: "pl" | "en") {
  const [clients, runs] = await Promise.all([listClients(ws.id), listRunsByWorkspace(ws.id)]);
  let sent = 0;
  for (const due of dueClients(clients, runs)) {
    const campaigns = [];
    for (const c of due.campaigns) {
      const run = runs.find((r) => r.id === c.runId)!;
      const { token } = await createShare({ runId: run.id, workspaceId: ws.id, createdBy: user.email, showPrices: false, showResults: true, days: 30 });
      campaigns.push({ run, link: shareUrl(siteUrl, locale, token) });
    }
    const mail = weeklyText({ client: due.name, agency: ws.name, locale, campaigns });
    await sendMail({ to: due.email, fromName: ws.name, subject: mail.subject, text: mail.text, replyTo: user.email });
    await updateClient(due.clientId, { lastWeeklyReportAt: new Date().toISOString() });
    sent++;
  }
  return sent;
}
