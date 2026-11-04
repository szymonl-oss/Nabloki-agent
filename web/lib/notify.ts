// Tells the supervising person when something needs them, so they don't have to
// keep the app open: a Slack incoming webhook and/or an email.
import { notifyTargets } from "./integrations/accounts";
import { mailerConfigured, sendMail } from "./outreach/mailer";
import { freshClientFeedback, type Run } from "./agent/schemas";
import { siteUrl } from "./site";
import { slackBlocks } from "./integrations/slack";
import { decisionsFor, type Decision } from "./decisions";
import { pushDecisions } from "./push";

export type Attention = {
  key: string;
  text: string;
  dealId?: string;
  /** A message waiting for approval: Slack shows its text with Approve / Don't send buttons. */
  approve?: { messageId: string; preview: string; heldFor?: string[] };
  /** The full decision (what happens after each choice), for Slack buttons. */
  decision?: Decision;
};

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
      items.push({ key: `esc:${d.id}:${d.messages.length}`, dealId: d.id, text: `${d.creatorName}: ${d.escalation.summary || (pl ? "eskalacja" : "escalation")}` });
    }
    for (const m of d.messages) {
      if (m.status === "awaiting_approval") {
        const preview = m.body.length > 700 ? `${m.body.slice(0, 700)}…` : m.body;
        const held = m.heldFor?.length ? m.heldFor : undefined;
        const what = held ? (pl ? "wiadomość wstrzymana do sprawdzenia" : "message held for a check") : pl ? "wiadomość czeka na akceptację" : "message awaiting approval";
        items.push({ key: `msg:${m.id}`, dealId: d.id, text: `${d.creatorName}: ${what}`, approve: { messageId: m.id, preview, ...(held ? { heldFor: held } : {}) } });
      }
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
        disclosure_missing: ["post bez oznaczenia reklamy", "post without an ad disclosure"],
      };
      items.push({ key: `task:${d.id}:${task.kind}:${d.production!.reviews.length}`, dealId: d.id, text: `${d.creatorName}: ${(label[task.kind] ?? [task.kind, task.kind])[pl ? 0 : 1]}` });
    }
  }
  return items;
}

export function notificationsConfigured() {
  return Boolean(process.env.SLACK_WEBHOOK_URL || (process.env.NOTIFY_EMAIL && mailerConfigured()));
}

type Targets = { slack: string | null; email: string | null; slackApp: boolean };

async function send(targets: Targets, title: string, body: string, blocks?: unknown[]) {
  let sent = false;
  if (targets.slack) {
    try {
      const res = await fetch(targets.slack, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(blocks ? { text: title, blocks } : { text: `*${title}*\n${body}` }),
        signal: AbortSignal.timeout(10_000),
      });
      sent = res.ok || sent;
    } catch (err) {
      console.error("slack notification failed", err);
    }
  }
  if (targets.email && mailerConfigured()) {
    try {
      await sendMail({ to: targets.email, fromName: "Nabloki", subject: title, text: body });
      sent = true;
    } catch (err) {
      console.error("email notification failed", err);
    }
  }
  return sent;
}

/** The workspace owner's address: the default for accounts that set nothing up. */
async function ownerEmail(workspaceId: string | undefined) {
  if (!workspaceId) return null;
  const { listUsers } = await import("./auth");
  return (await listUsers()).find((u) => u.workspaceId === workspaceId && u.workspaceRole === "owner")?.email ?? null;
}

/**
 * The agency's own Slack/email; otherwise the owner's email. The installation's
 * SLACK_WEBHOOK_URL / NOTIFY_EMAIL are a fallback only for invite-only installs: with
 * open sign-up they'd receive other companies' campaign details.
 */
export async function targetsFor(workspaceId: string | undefined): Promise<Targets> {
  const own = await notifyTargets({ workspaceId }).catch(() => null);
  if (own) return { slack: own.slackWebhook, email: own.email, slackApp: Boolean(own.slackApp) };
  const installation = { slack: process.env.SLACK_WEBHOOK_URL ?? null, email: process.env.NOTIFY_EMAIL ?? null, slackApp: false };
  if (process.env.NABLOKI_OPEN_SIGNUP !== "1" && (installation.slack || installation.email)) return installation;
  return { slack: null, email: await ownerEmail(workspaceId), slackApp: false };
}

/** Sends one digest of new items to the agency's Slack/email (or the installation's). Returns true if anything was sent. */
export async function notify(run: Run, items: Attention[], path = "/app/inbox") {
  if (!items.length) return false;
  // Phones first: each decision with its own buttons (independent of Slack and email).
  const decided = new Map(decisionsFor(run, { locale: run.locale }).map((d) => [d.key, d]));
  const forPhone = items.map((i) => i.decision ?? decided.get(i.key)).filter((d): d is Decision => Boolean(d));
  const pushed = await pushDecisions(run.workspaceId, run.locale, forPhone).catch(() => 0);
  const targets = await targetsFor(run.workspaceId);
  if (!targets.slack && !(targets.email && mailerConfigured())) return pushed > 0;
  const pl = run.locale === "pl";
  const link = `${siteUrl}/${run.locale}${path}`;
  const title = pl
    ? `Nabloki, do decyzji: ${items.length} (${run.brand?.name ?? run.input.url})`
    : `Nabloki, to decide: ${items.length} (${run.brand?.name ?? run.input.url})`;
  // Only our own Slack app can receive button clicks; a plain webhook gets text and a link.
  let blocks: unknown[] | undefined;
  if (targets.slackApp) {
    const decisions = new Map(decisionsFor(run, { locale: run.locale }).map((d) => [d.key, d]));
    blocks = slackBlocks(run, title, items.map((i) => ({ ...i, decision: decisions.get(i.key) })), (p) => `${siteUrl}/${run.locale}${p}`);
  }
  return send(targets, title, `${items.map((i) => `• ${i.text}`).join("\n")}\n\n${link}`, blocks);
}

/** Decisions as notification items: the title as text, the full decision for Slack buttons. */
export const asAttention = (d: Decision, prefix = ""): Attention => ({ key: d.key, text: `${prefix}${d.summary}`, dealId: d.dealId ?? undefined, decision: d });

/** The morning review: every decision not announced yet, across the account's campaigns, in one message. */
export async function notifyDigest(workspaceId: string, locale: "pl" | "en", title: string, lines: string[], items: Attention[]) {
  await pushDecisions(workspaceId, locale, items.map((i) => i.decision).filter((d): d is Decision => Boolean(d))).catch(() => 0);
  const targets = await targetsFor(workspaceId);
  if (!targets.slack && !(targets.email && mailerConfigured())) return false;
  const blocks = targets.slackApp && items[0]?.decision ? slackBlocks({ id: items[0].decision.runId, locale }, title, items, (p) => `${siteUrl}/${locale}${p}`) : undefined;
  return send(targets, title, `${lines.map((l) => `• ${l}`).join("\n")}\n\n${siteUrl}/${locale}/app/inbox?start=1`, blocks);
}

/** A message for the whole agency (e.g. the daily calendar digest). */
export async function notifyWorkspace(workspaceId: string, locale: "pl" | "en", title: string, lines: string[], path: string) {
  const targets = await targetsFor(workspaceId);
  if (!targets.slack && !(targets.email && mailerConfigured())) return false;
  return send(targets, title, `${lines.map((l) => `• ${l}`).join("\n")}\n\n${siteUrl}/${locale}${path}`);
}
