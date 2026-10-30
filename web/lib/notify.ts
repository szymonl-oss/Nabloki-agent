// Tells the supervising person when something needs them, so they don't have to
// keep the app open: a Slack incoming webhook and/or an email.
import { notifyTargets } from "./integrations/accounts";
import { mailerConfigured, sendMail } from "./outreach/mailer";
import { freshClientFeedback, type Run } from "./agent/schemas";
import { siteUrl } from "./site";

export type Attention = { key: string; text: string };

/** Everything in a run that currently waits for a person, with a stable key per item. */
export function attentionItems(run: Run): Attention[] {
  const o = run.outreach;
  const pl = run.locale === "pl";
  const items: Attention[] = [];
  const fresh = freshClientFeedback(run);
  const count = fresh.campaigns.length + fresh.creators.length;
  if (count) {
    const last = [...fresh.campaigns, ...fresh.creators].map((x) => x.clientFeedback!.at).sort().at(-1);
    items.push({ key: `client:${last}`, text: pl ? `Klient zostawił uwagi (${count})` : `Client feedback (${count})` });
  }
  if (!o) return items;
  for (const d of o.deals) {
    if (d.status === "needs_you" && d.escalation) {
      items.push({ key: `esc:${d.id}:${d.messages.length}`, text: `${d.creatorName}: ${d.escalation.summary || (pl ? "eskalacja" : "escalation")}` });
    }
    for (const m of d.messages) {
      if (m.status === "awaiting_approval") items.push({ key: `msg:${m.id}`, text: `${d.creatorName}: ${pl ? "wiadomość czeka na akceptację" : "message awaiting approval"}` });
    }
    const task = d.production?.task;
    if (task) {
      const label: Record<string, [string, string]> = {
        approve_contract: ["umowa do zatwierdzenia", "agreement to approve"],
        ship_manually: ["produkt do wysłania", "product to ship"],
        review_content: ["treść do oceny", "content to review"],
        check_message: ["wiadomość do sprawdzenia", "message to check"],
        overdue: ["minął termin szkicu", "draft deadline missed"],
        pay_invoice: ["faktura do zapłaty", "invoice to pay"],
        comment_alert: ["niepokojące komentarze pod postem", "worrying comments under the post"],
      };
      items.push({ key: `task:${d.id}:${task.kind}:${d.production!.reviews.length}`, text: `${d.creatorName}: ${(label[task.kind] ?? [task.kind, task.kind])[pl ? 0 : 1]}` });
    }
  }
  return items;
}

export function notificationsConfigured() {
  return Boolean(process.env.SLACK_WEBHOOK_URL || (process.env.NOTIFY_EMAIL && mailerConfigured()));
}

/** Sends one digest of new items to the agency's Slack/email (or the installation's). Returns true if anything was sent. */
export async function notify(run: Run, items: Attention[], path = `/app/${run.id}/outreach`) {
  if (!items.length) return false;
  const targets = await notifyTargets(run).catch(() => null);
  const slack = targets ? targets.slackWebhook : (process.env.SLACK_WEBHOOK_URL ?? null);
  const email = targets ? targets.email : (process.env.NOTIFY_EMAIL ?? null);
  if (!slack && !(email && mailerConfigured())) return false;
  const pl = run.locale === "pl";
  const link = `${siteUrl}/${run.locale}${path}`;
  const title = pl
    ? `Nabloki: ${items.length} ${items.length === 1 ? "sprawa czeka" : "spraw czeka"} na Twoją decyzję (${run.brand?.name ?? run.input.url})`
    : `Nabloki: ${items.length} item${items.length === 1 ? "" : "s"} need${items.length === 1 ? "s" : ""} your call (${run.brand?.name ?? run.input.url})`;
  const body = `${items.map((i) => `• ${i.text}`).join("\n")}\n\n${link}`;
  let sent = false;
  if (slack) {
    try {
      const res = await fetch(slack, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: `*${title}*\n${body}` }),
        signal: AbortSignal.timeout(10_000),
      });
      sent = res.ok || sent;
    } catch (err) {
      console.error("slack notification failed", err);
    }
  }
  if (email && mailerConfigured()) {
    try {
      await sendMail({ to: email, fromName: "Nabloki", subject: title, text: body });
      sent = true;
    } catch (err) {
      console.error("email notification failed", err);
    }
  }
  return sent;
}
