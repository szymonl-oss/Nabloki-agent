// The managed mailbox: every account gets an address on the platform's sending domain
// (lumi@collabs.nabloki.pl), so it can start without connecting a mailbox. Replies go
// to lumi+<dealId>@…, arrive through the provider's inbound webhook and wait in a queue
// for the negotiator's next tick. A connected mailbox of the agency or client wins.
// Provider-agnostic: SMTP out (MANAGED_SMTP_*), JSON or raw MIME in.
import { createHash } from "node:crypto";
import { kvDelete, kvGet, kvList, kvSet } from "../kv";
import { getWorkspace, type Workspace } from "../workspace";
import type { InboundMail, MailAccount } from "./mailer";

export const managedDomain = () => (process.env.MANAGED_MAIL_DOMAIN || "").trim().toLowerCase();

export const managedMailEnabled = () =>
  Boolean(managedDomain() && process.env.MANAGED_SMTP_HOST && process.env.MANAGED_SMTP_USER && process.env.MANAGED_SMTP_PASS && process.env.MANAGED_INBOUND_SECRET);

// ---- Addresses ----

const slugify = (name: string) =>
  name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ł/g, "l")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 30) || "marka";

/** The account's own local part (lumi, lumi-2…), chosen once and kept. */
export async function mailSlugFor(ws: Pick<Workspace, "id" | "name">) {
  const own = (await kvList<{ slug: string; workspaceId: string }>("mailSlugs")).find((x) => x.workspaceId === ws.id);
  if (own) return own.slug;
  const base = slugify(ws.name);
  for (let i = 1; ; i++) {
    const slug = i === 1 ? base : `${base}-${i}`;
    if (!(await kvGet("mailSlugs", slug))) {
      await kvSet("mailSlugs", slug, { slug, workspaceId: ws.id });
      return slug;
    }
  }
}

export const workspaceForSlug = async (slug: string) => (await kvGet<{ workspaceId: string }>("mailSlugs", slug))?.workspaceId ?? null;

/** The account's managed mailbox, when the installation offers one. */
export async function managedAccount(workspaceId: string | undefined): Promise<MailAccount | null> {
  if (!managedMailEnabled() || !workspaceId) return null;
  const ws = await getWorkspace(workspaceId);
  if (!ws) return null;
  const slug = await mailSlugFor(ws);
  return {
    host: process.env.MANAGED_SMTP_HOST!,
    port: Number(process.env.MANAGED_SMTP_PORT || 587),
    imapHost: "",
    imapPort: 0,
    user: process.env.MANAGED_SMTP_USER!,
    from: `${slug}@${managedDomain()}`,
    auth: { pass: process.env.MANAGED_SMTP_PASS! },
    managed: { slug, domain: managedDomain(), workspaceId },
  };
}

/** Where a creator's reply to this conversation goes. */
export const replyAddress = (account: MailAccount, dealId: string) => (account.managed ? `${account.managed.slug}+${dealId}@${account.managed.domain}` : null);

/** lumi+deal@domain → { slug, dealId } (dealId null for the bare address). */
export function parseManagedAddress(address: string) {
  const m = new RegExp(`^([a-z0-9-]+)(?:\\+([A-Za-z0-9_-]+))?@${managedDomain().replace(/\./g, "\\.")}$`).exec(address.trim().toLowerCase());
  return m ? { slug: m[1], dealId: m[2] ?? null } : null;
}

// ---- Warm-up and reputation ----

const DAY = 86_400_000;
const today = () => new Date().toISOString().slice(0, 10);

/** A new sender starts small: 10 a day, then 20, 35, and after two weeks the campaign's own limit. */
export function warmupLimit(startedAt: string | null, now = Date.now()) {
  if (!startedAt) return 10;
  const days = (now - Date.parse(startedAt)) / DAY;
  return days < 3 ? 10 : days < 7 ? 20 : days < 14 ? 35 : Infinity;
}

type Health = { startedAt: string; days: Record<string, { sent: number; bounced: number }>; pausedAt?: string | null };

const health = async (workspaceId: string) => (await kvGet<Health>("mailHealth", workspaceId)) ?? { startedAt: "", days: {} };

/** How many more managed emails this account may send today. */
export async function managedAllowance(workspaceId: string) {
  const h = await health(workspaceId);
  const sent = h.days[today()]?.sent ?? 0;
  return Math.max(0, warmupLimit(h.startedAt || null) - sent);
}

export async function recordManagedSend(workspaceId: string) {
  const h = await health(workspaceId);
  const d = today();
  const days = Object.fromEntries(Object.entries(h.days).filter(([k]) => Date.parse(k) > Date.now() - 14 * DAY));
  days[d] = { sent: (days[d]?.sent ?? 0) + 1, bounced: days[d]?.bounced ?? 0 };
  await kvSet<Health>("mailHealth", workspaceId, { ...h, startedAt: h.startedAt || new Date().toISOString(), days });
}

/** Too many bounces in the last 7 days (at least 5, over 8% of what was sent): stop sending. */
export function tooManyBounces(h: Pick<Health, "days">) {
  const recent = Object.entries(h.days).filter(([k]) => Date.parse(k) > Date.now() - 7 * DAY);
  const sent = recent.reduce((n, [, v]) => n + v.sent, 0);
  const bounced = recent.reduce((n, [, v]) => n + v.bounced, 0);
  return bounced >= 5 && bounced / Math.max(sent, 1) > 0.08;
}

/** A bounce or complaint: the address is never mailed again; the account may get paused. Returns true when it should pause. */
export async function recordBounce(email: string, workspaceId: string | null, kind: "bounce" | "complaint") {
  const address = email.trim().toLowerCase();
  await kvSet("mailSuppressions", address, { email: address, kind, at: new Date().toISOString() });
  if (!workspaceId) return false;
  const h = await health(workspaceId);
  const d = today();
  h.days[d] = { sent: h.days[d]?.sent ?? 0, bounced: (h.days[d]?.bounced ?? 0) + 1 };
  const pause = !h.pausedAt && tooManyBounces(h);
  if (pause) h.pausedAt = new Date().toISOString();
  await kvSet("mailHealth", workspaceId, h);
  return pause;
}

export const suppressedAddresses = async () => new Set((await kvList<{ email: string }>("mailSuppressions")).map((s) => s.email));

// ---- Inbound queue ----

type Queued = { id: string; runId: string; dealId: string | null; mail: InboundMail; at: string };

export async function queueInbound(runId: string, dealId: string | null, mail: InboundMail) {
  const id = createHash("sha256").update(`${runId}:${mail.messageId ?? `${mail.from}:${mail.date}:${mail.subject}`}`).digest("hex").slice(0, 32);
  await kvSet<Queued>("inboundQueue", id, { id, runId, dealId, mail, at: new Date().toISOString() });
}

/** Replies waiting for this campaign; ones already recorded on a deal are dropped from the queue. */
export async function takeInbound(runId: string, processed: Set<string>) {
  const out: (InboundMail & { dealId: string | null })[] = [];
  for (const q of (await kvList<Queued>("inboundQueue")).filter((x) => x.runId === runId)) {
    if (q.mail.messageId && processed.has(q.mail.messageId)) {
      await kvDelete("inboundQueue", q.id);
      continue;
    }
    out.push({ ...q.mail, dealId: q.dealId });
  }
  return out;
}
