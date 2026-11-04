import type { Emit } from "../agent/engine";
import { withUsageScope } from "../agent/usage";
import { fromManager, rateCardFromFile, rateCardFromText } from "../managers";
import type { MailAttachment } from "./mailer";
import type { Run } from "../agent/schemas";
import { openSlots } from "../rewards";
import { categoriesOf, rulesFor } from "../rules";
import { getRun, listRunsByWorkspace, updateRun } from "../store";
import { demoProductionInbound } from "../production/engine";
import { productionInbound, productionStep } from "../production/runner";
import { benchmarksFor, rateHint, type Benchmarks } from "../benchmarks";
import { resultsStep } from "../results/runner";
import { brandMemory, isOptedOut } from "../agent/memory";
import { apiDirectEnabled, socialProfile, type SocialPlatform } from "../agent/apidirect";
import { claudeOutreachEngine, demoInbound, demoOutreachEngine, type DealContext, type OutreachEngine } from "./engine";
import { accessForWorkspace, BRAND_TRIAL } from "../billing";
import { getClient, getWorkspace, isAway, workspaceKind } from "../workspace";
import { capacity } from "../capacity";
import { marketOf } from "../markets";
import { kvGet, kvSet } from "../kv";
import { withExclusiveLock } from "../db";
import { reportError } from "../monitoring";
import { hasMailbox, mailboxFor } from "../integrations/accounts";
import { fetchInbound, sendMail, type InboundMail, type MailAccount } from "./mailer";
import { agentText, checkOutbound, describeFlags, doubtText } from "./guard";
import { recordAgreement, settledAnalysis, sieveEmail, sieveReply } from "./sieve";
import { proposeReplacements } from "./replacements";
import { notifyUrgent } from "../decisions/digest";
import { translatePending } from "../translate";
import { learnFromEdits } from "./style";
import { managedAllowance, recordManagedSend, replyAddress, suppressedAddresses, takeInbound } from "./managed";
import {
  composeBody,
  DAY_MS,
  decideReply,
  followUpDueAt,
  gate,
  legalFooter,
  noResponseDue,
  sentInLastDay,
} from "./policy";
import type { Deal, OutreachSettings } from "./schemas";
import { newMessage, now, pushEvent, shortId, timeScale, withDeal } from "./state";

export { timeScale };

const CONTACTS_PER_TICK = 3;

let engineOverride: OutreachEngine | null = null;
export function setOutreachEngineForTests(e: OutreachEngine | null) {
  engineOverride = e;
}
const engineFor = (run: Run) => engineOverride ?? (run.demo ? demoOutreachEngine : claudeOutreachEngine);

type Mail = { send: typeof sendMail; fetch: typeof fetchInbound };
let mailOverride: Mail | null = null;
export function setMailerForTests(m: Mail | null) {
  mailOverride = m;
}

function dealContext(run: Run, deal: Deal): DealContext | null {
  const creator = run.creators.find((c) => c.id === deal.creatorId);
  const campaign = run.campaigns.find((c) => c.id === deal.campaignId);
  if (!creator || !campaign || !run.brand || !run.outreach) return null;
  return { brand: run.brand, campaign, creator, deal, settings: run.outreach.settings };
}

// ---- Setup ----

export class OutreachError extends Error {}

export async function startOutreach(runId: string, creatorIds: string[], requested: OutreachSettings) {
  const run = await getRun(runId);
  if (!run) throw new OutreachError("not_found");
  // Who else approves comes from the company's settings, never from the request.
  const company = run.workspaceId ? await getWorkspace(run.workspaceId) : null;
  const settings: OutreachSettings = { ...requested, approvals: company?.approvals ?? undefined };
  if (!run.demo && !mailOverride && !(await hasMailbox(run))) throw new OutreachError("mailbox_not_configured");
  // A visit needs times to choose from, before any creator hears from us.
  if (settings.reward === "visit" && !openSlots(settings).length) throw new OutreachError("slots_missing");
  // Regulated industries: a banned one never starts; the others only after a person confirmed the rules.
  if (run.brand) {
    const chosen = settings.rules?.categories ?? categoriesOf(run.brand);
    const market = [run.brand.market?.country ?? "US", run.brand.market?.language ?? run.locale] as const;
    const rules = rulesFor(chosen, ...market);
    // What the brand analysis found can't be unticked to get around a ban (a keyword guess can).
    if (rulesFor([...chosen, ...(run.brand.regulated ?? [])], ...market).some((r) => r.banned)) throw new OutreachError("category_banned");
    if (rules.length && !settings.rules?.confirmedAt) throw new OutreachError("rules_not_confirmed");
  }
  // The agency's client approves creators first: only those with the client's 👍 are contacted.
  if (run.clientId && (await getClient(run.clientId))?.requireClientCreatorApproval) {
    const approved = new Set(run.creators.filter((c) => c.clientFeedback?.vote === "up").map((c) => c.id));
    if (creatorIds.some((id) => !approved.has(id))) throw new OutreachError("client_approval_missing");
  }
  const plan = await accessForWorkspace(run.workspaceId);
  if (plan.readOnly) throw new OutreachError(plan.reason === "unverified" ? "unverified" : "read_only");
  // A brand on its trial talks to a limited number of creators (no mass mailing from trial accounts).
  if (plan.reason === "trial" && run.workspaceId) {
    const ws = await getWorkspace(run.workspaceId);
    if (workspaceKind(ws) === "brand") {
      const inTalks = (await listRunsByWorkspace(run.workspaceId)).reduce((n, r) => n + (r.outreach?.deals.length ?? 0), 0);
      if (inTalks + creatorIds.length > BRAND_TRIAL.creators) throw new OutreachError("trial_limit");
    }
  }

  // People who opted out in an earlier campaign of this brand are never contacted again.
  const memory = await brandMemory(run.input.url, run.id, { workspaceId: run.workspaceId, clientId: run.clientId });

  return updateRun(runId, (r) => {
    r.outreach ??= { settings, paused: false, createdAt: now().toISOString(), deals: [], sentLog: [], events: [], lastTickAt: null };
    const o = r.outreach;
    o.settings = settings;
    const existing = new Set(o.deals.map((d) => d.creatorId));
    let added = 0;
    for (const id of creatorIds) {
      const creator = r.creators.find((c) => c.id === id);
      if (!creator || existing.has(id)) continue;
      if (isOptedOut(memory, creator)) {
        pushEvent(r.outreach, { kind: "opted_out", detail: creator.name });
        continue;
      }
      o.deals.push({
        id: shortId(),
        creatorId: creator.id,
        campaignId: creator.campaignId,
        creatorName: creator.name,
        tier: creator.tier,
        language: creator.language ?? r.brand?.market.language ?? r.locale,
        email: null,
        emailSource: null,
        status: "finding_contact",
        messages: [],
        followUpsSent: 0,
        lastOutboundAt: null,
        lastClassification: null,
        proposedRate: null,
        agreedRate: null,
        escalation: null,
      });
      added++;
    }
    pushEvent(o, { kind: "started", detail: String(added) });
  });
}

// ---- The loop ----

// Shared across module copies (route handlers vs. the background timer), so a run is
// never ticked twice at the same time, which could send the same email twice.
const gt = globalThis as { __nablokiTicking?: Set<string> };
const ticking = (gt.__nablokiTicking ??= new Set<string>());

/** One pass of the negotiator over a run. Safe to call often: concurrent calls are skipped. */
export async function tick(runId: string) {
  if (ticking.has(runId)) return;
  ticking.add(runId);
  try {
    // Several server instances (or the timer and the cron) never work on the same campaign at once.
    const owner = await getRun(runId);
    await withExclusiveLock(`tick:${runId}`, () => withUsageScope(owner?.workspaceId, async () => {
      const run = await getRun(runId);
      if (!run?.outreach || run.outreach.paused) return;
      const engine = engineFor(run);
      const scale = timeScale(run);

      await findContacts(runId, engine, scale);
      await sendDue(runId);
      await readReplies(runId, engine, scale);
      await followUps(runId, engine, scale);
      await proposeReplacements(runId);
      await learnFromEdits(runId, engine);
      await productionStep(runId);
      await resultsStep(runId);
      await sendDue(runId); // production messages sent by the producer shouldn't wait for the next tick
      // Messages in a language the person doesn't read get a translation next to the original.
      await translatePending(runId);

      await notifyUrgent((await getRun(runId))!, scale.day);
      await updateRun(runId, (r) => {
        if (r.outreach) r.outreach.lastTickAt = now().toISOString();
      });
    }));
  } catch (err) {
    reportError(err, { where: "outreach tick", runId });
  } finally {
    ticking.delete(runId);
  }
}


/** A business email published on the creator's Instagram, TikTok or YouTube profile (API Direct). */
async function profileEmail(run: Run, creator: DealContext["creator"]): Promise<{ email: string; sourceUrl: string } | null> {
  if (run.demo || !apiDirectEnabled()) return null;
  const order: string[] = ["instagram", "tiktok", "youtube"];
  const profiles = creator.profiles.filter((p) => order.includes(p.platform)).sort((a, b) => order.indexOf(a.platform) - order.indexOf(b.platform));
  for (const p of profiles) {
    try {
      const found = await socialProfile(p.platform as SocialPlatform, p.url, { workspaceId: run.workspaceId });
      if (found?.email) return { email: found.email, sourceUrl: p.url };
    } catch {
      // No data now (outage, allowance used up): the web search below still runs.
    }
  }
  return null;
}

/** Which email law applies to a creator (their country, else the brand's market) and the sender's address for it. */
export function footerOpts(run: Run, deal: Deal, settings: OutreachSettings) {
  const creator = run.creators.find((c) => c.id === deal.creatorId);
  return { law: marketOf(creator?.country ?? run.brand?.market.country).law, address: settings.senderAddress ?? null };
}

type Slots = { day: string; used: Record<string, number> };

/**
 * How many new conversations this campaign may start now. The whole account shares one daily
 * pace that fits the person's time budget (lib/capacity), and campaigns take turns, so one
 * person keeps up with every decision and no campaign starves the others.
 */
async function startSlots(run: Run, want: number) {
  if (!run.workspaceId || !want) return want;
  const [ws, runs] = await Promise.all([getWorkspace(run.workspaceId), listRunsByWorkspace(run.workspaceId)]);
  // On holiday nobody would answer: new conversations wait until the person is back.
  if (isAway(ws)) return 0;
  const cap = capacity(runs, ws);
  const day = now().toISOString().slice(0, 10);
  const rec = (await kvGet<Slots>("contactSlots", run.workspaceId)) ?? { day, used: {} };
  const used = rec.day === day ? rec.used : {};
  const usedTotal = Object.values(used).reduce((a, b) => a + b, 0);
  const waiting = runs.filter((r) => r.outreach?.deals.some((d) => d.status === "finding_contact")).length || 1;
  const fairShare = Math.ceil(cap.sustainablePerDay / waiting) - (used[run.id] ?? 0);
  return Math.max(0, Math.min(want, cap.newContactsToday, cap.sustainablePerDay - usedTotal, fairShare));
}

async function takeSlots(run: Run, n: number) {
  if (!run.workspaceId || !n) return;
  const day = now().toISOString().slice(0, 10);
  const rec = (await kvGet<Slots>("contactSlots", run.workspaceId)) ?? { day, used: {} };
  const used = rec.day === day ? rec.used : {};
  await kvSet<Slots>("contactSlots", run.workspaceId, { day, used: { ...used, [run.id]: (used[run.id] ?? 0) + n } });
}

async function findContacts(runId: string, engine: OutreachEngine, scale: { hour: number }) {
  const run = (await getRun(runId))!;
  const waitingAll = run.outreach!.deals.filter((d) => d.status === "finding_contact");
  const slots = await startSlots(run, Math.min(waitingAll.length, CONTACTS_PER_TICK));
  const todo = waitingAll.slice(0, slots);
  // The rest wait for a free slot in the person's day: shown as queued, no email yet.
  const queuedIds = new Set(waitingAll.slice(slots).map((d) => d.id));
  if (waitingAll.some((d) => Boolean(d.waitingForSlot) !== queuedIds.has(d.id))) {
    await updateRun(runId, (r) => {
      for (const d of r.outreach!.deals) if (d.status === "finding_contact") d.waitingForSlot = queuedIds.has(d.id) || undefined;
    });
  }
  await takeSlots(run, todo.length);
  const memory = todo.length ? await brandMemory(run.input.url, run.id, { workspaceId: run.workspaceId, clientId: run.clientId }) : null;

  for (const deal of todo) {
    const ctx = dealContext(run, deal);
    if (!ctx) continue;
    const emit: Emit = () => {};
    // An address the creator published on their own profile first; a web search only without one.
    let contact: { email: string | null; sourceUrl: string | null } = (await profileEmail(run, ctx.creator)) ?? { email: null, sourceUrl: null };
    if (!contact.email) {
      try {
        contact = await engine.findContact(ctx, emit);
      } catch (err) {
        console.error("findContact failed", err);
      }
    }
    const email = contact.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email) ? contact.email.toLowerCase() : null;
    const source = email && contact.sourceUrl && /^https?:\/\//.test(contact.sourceUrl) ? contact.sourceUrl : null;
    // An email without a page where it's published is treated as a guess and dropped.
    const verified = email && source ? email : null;

    let draft: { subject: string; body: string } | null = null;
    try {
      draft = await engine.draftFirst({ ...ctx, channel: verified ? "email" : "dm" });
    } catch (err) {
      console.error("draftFirst failed", err);
    }

    await withDeal(runId, deal.id, (d, o) => {
      if (d.status !== "finding_contact") return;
      if (verified && memory && isOptedOut(memory, { name: d.creatorName }, verified)) {
        d.status = "opted_out";
        pushEvent(o, { kind: "opted_out", dealId: d.id, detail: d.creatorName });
        return;
      }
      d.email = verified;
      d.emailSource = verified ? source : null;
      if (!draft) {
        d.status = "needs_you";
        d.escalation = { reason: "model_unsure", summary: "", recommendation: "", suggestedReply: null };
        return;
      }
      if (!verified) {
        d.status = "manual";
        d.messages.push(newMessage({ direction: "out", kind: "dm", subject: "", body: composeBody(draft.body, o.settings, null), status: "manual", sendAt: null }));
        pushEvent(o, { kind: "contact_missing", dealId: d.id, detail: d.creatorName });
        return;
      }
      const g = gate(o.settings.autonomy.first, o.settings, now(), scale.hour);
      d.messages.push(
        newMessage({
          direction: "out",
          kind: "first",
          subject: draft.subject,
          body: composeBody(draft.body, o.settings, legalFooter(d.language, d.emailSource, footerOpts(run, d, o.settings))),
          status: g.status,
          sendAt: g.sendAt,
        }),
      );
      d.status = "ready";
      pushEvent(o, { kind: "contact_found", dealId: d.id, detail: d.creatorName });
      pushEvent(o, { kind: "drafted", dealId: d.id, detail: d.creatorName });
    });
  }
}

async function sendDue(runId: string) {
  const run = (await getRun(runId))!;
  const o = run.outreach!;
  const due = o.deals.flatMap((d) =>
    d.messages
      .filter((m) => m.status === "scheduled" && m.sendAt && new Date(m.sendAt) <= now())
      .map((m) => ({ deal: d, message: m })),
  );
  // An agency that hasn't paid after its grace period doesn't send anything new.
  if (due.length && (await accessForWorkspace(run.workspaceId)).readOnly) return;
  let budget = o.settings.dailyLimit - sentInLastDay(o, now());
  // Resolved on the first real send (refreshing an OAuth token if needed), then reused.
  let account: MailAccount | null | undefined;

  for (const { deal, message } of due) {
    if (!deal.email || ["opted_out", "stopped", "declined"].includes(deal.status)) continue;
    // What the agent wrote on its own is read once more before it leaves; anything that
    // needs a person's eye waits for them, with the reasons. A person's decision is final.
    if (!message.approvedBy) {
      const flags = checkOutbound(message, { run, deal, settings: o.settings });
      // Only when the code checks found nothing: Jev can add a doubt, never remove one.
      if (!flags.length) {
        const doubt = await sieveEmail(agentText(message.body, o.settings), o.settings, { demo: run.demo }).catch(() => null);
        if (doubt) flags.push({ kind: "doubt", detail: doubtText(doubt, run.locale) });
      }
      if (flags.length) {
        await withDeal(runId, deal.id, (d, out) => {
          const m = d.messages.find((x) => x.id === message.id);
          if (!m || m.status !== "scheduled") return;
          m.status = "awaiting_approval";
          m.sendAt = null;
          m.heldFor = describeFlags(flags, run.locale);
          pushEvent(out, { kind: "held", dealId: d.id, detail: d.creatorName });
        });
        continue;
      }
    }
    if (budget <= 0) {
      await updateRun(runId, (r) => {
        const last = r.outreach!.events.at(-1);
        if (last?.kind !== "daily_limit") pushEvent(r.outreach!, { kind: "daily_limit" });
      });
      return;
    }
    budget--;

    const previousIds = deal.messages.map((m) => m.messageId).filter((x): x is string => Boolean(x));
    // Thread under the last email (portal entries have no email behind them).
    const lastInbound = [...deal.messages].reverse().find((m) => m.direction === "in" && m.messageId);
    let messageId: string | null = null;
    let error: string | null = null;
    try {
      if (run.demo) {
        messageId = `<demo-${message.id}@nabloki.local>`;
      } else {
        const send = mailOverride?.send ?? sendMail;
        account ??= await mailboxFor(run);
        const managed = account?.managed;
        if (managed) {
          // The shared sending domain: warm up slowly and never mail an address that bounced.
          if ((await managedAllowance(managed.workspaceId)) <= 0) {
            await updateRun(runId, (r) => {
              const last = r.outreach!.events.at(-1);
              if (last?.kind !== "daily_limit") pushEvent(r.outreach!, { kind: "daily_limit" });
            });
            return;
          }
          if ((await suppressedAddresses()).has(deal.email.toLowerCase())) throw new Error("address_bounced");
        }
        ({ messageId } = await send({
          // A manager answering for the creator gets our replies; the creator's own address otherwise.
          to: deal.manager?.email || deal.email,
          fromName: o.settings.senderName,
          subject: message.subject,
          text: message.body,
          inReplyTo: lastInbound?.messageId ?? null,
          references: previousIds,
          replyTo: account ? replyAddress(account, deal.id) : null,
        }, account));
        if (managed) await recordManagedSend(managed.workspaceId);
      }
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    }

    await withDeal(runId, deal.id, (d, out) => {
      const m = d.messages.find((x) => x.id === message.id);
      if (!m || m.status !== "scheduled") return; // vetoed meanwhile
      if (error) {
        m.status = "failed";
        m.error = error;
        d.status = "needs_you";
        d.escalation = { reason: "send_failed", summary: error, recommendation: "", suggestedReply: m.body };
        pushEvent(out, { kind: "send_failed", dealId: d.id, detail: d.creatorName });
        return;
      }
      m.status = "sent";
      m.sentAt = now().toISOString();
      m.messageId = messageId;
      d.lastOutboundAt = m.sentAt;
      out.sentLog.push(m.sentAt);
      out.sentLog = out.sentLog.slice(-1000);
      if (m.kind === "first") d.status = "contacted";
      if (m.kind === "followup") d.followUpsSent += 1;
      pushEvent(out, { kind: "sent", dealId: d.id, detail: d.creatorName });
    });
  }
}

async function readReplies(runId: string, engine: OutreachEngine, scale: { day: number }) {
  const run = (await getRun(runId))!;
  const o = run.outreach!;
  const open = o.deals.filter((d) => d.email && ["contacted", "replied", "agreed", "needs_you", "ready"].includes(d.status));
  if (!open.length) return;

  type Incoming = { deal: Deal; text: string; subject: string; messageId: string | null; date: string; from?: string; attachments?: MailAttachment[] };
  const incoming: Incoming[] = [];

  if (run.demo) {
    // Simulated creators answer half a "day" after our last message.
    open.forEach((deal) => {
      const lastOut = [...deal.messages].reverse().find((m) => m.direction === "out" && m.status === "sent");
      const lastIn = [...deal.messages].reverse().find((m) => m.direction === "in");
      if (!lastOut?.sentAt || (lastIn && lastIn.createdAt > lastOut.sentAt)) return;
      if (now().getTime() - new Date(lastOut.sentAt).getTime() < scale.day / 2) return;
      const index = o.deals.indexOf(deal);
      const text = deal.production
        ? demoProductionInbound(deal, index, deal.production.discount?.code ?? null, o.settings.production?.disclosureTags ?? [], () => openSlots(o.settings)[0] ?? null)
        : demoInbound(deal, index, o.settings.rateLimits[deal.tier], o.settings.currency);
      if (text) incoming.push({ deal, text, subject: `Re: ${lastOut.subject}`, messageId: `<demo-in-${shortId()}@example.com>`, date: now().toISOString() });
    });
  } else {
    const fetch = mailOverride?.fetch ?? fetchInbound;
    const since = new Date(new Date(o.createdAt).getTime() - DAY_MS);
    const seen = new Set(o.deals.flatMap((d) => d.messages.map((m) => m.messageId)).filter((x): x is string => Boolean(x)));
    // The managed mailbox gets replies by webhook (queued per campaign); others are read over IMAP.
    const mails: (InboundMail & { dealId?: string | null })[] = await mailboxFor(run)
      // Managers who answer for a creator write from their own address: read theirs too.
      .then((account) => (account?.managed ? takeInbound(runId, seen) : fetch(since, [...new Set(open.flatMap((d) => [d.email!, d.manager?.email].filter((x): x is string => Boolean(x))))], account)))
      .catch((err) => {
        console.error("fetchInbound failed", err);
        return [];
      });
    for (const mail of mails) {
      if (mail.messageId && seen.has(mail.messageId)) continue;
      if (mail.messageId) seen.add(mail.messageId);
      const ours = (id: string | null) => id && open.find((d) => d.messages.some((m) => m.messageId === id));
      const deal =
        open.find((d) => d.id === mail.dealId) || ours(mail.inReplyTo) || mail.references.map(ours).find(Boolean) || open.find((d) => d.email === mail.from || d.manager?.email === mail.from);
      if (deal) incoming.push({ deal, text: mail.text, subject: mail.subject, messageId: mail.messageId, date: mail.date, from: mail.from, attachments: mail.attachments });
    }
  }

  let benchmarks: Benchmarks | null = null;
  for (const inc of incoming) {
    // Record the email first, so it's never processed twice even if analysis fails.
    const inboundId = shortId();
    await withDeal(runId, inc.deal.id, (d, out) => {
      d.messages.push(
        newMessage({ id: inboundId, direction: "in", kind: "inbound", subject: inc.subject, body: inc.text, status: "received", sendAt: null, sentAt: inc.date, messageId: inc.messageId }),
      );
      // The creator answered: drop follow-ups that were waiting to go out.
      d.messages.forEach((m) => {
        if (m.kind === "followup" && (m.status === "scheduled" || m.status === "awaiting_approval")) m.status = "cancelled";
      });
      pushEvent(out, { kind: "reply", dealId: d.id, detail: d.creatorName });
    });

    // A manager or agency answering for the creator: from now on we write to them, and read their rates.
    const answeredFor = inc.deal.manager ? null : fromManager({ from: inc.from, creatorEmail: inc.deal.email, text: inc.text });
    if (answeredFor) {
      const currency = run.outreach!.settings.currency;
      let rateCard = rateCardFromText(inc.text, currency);
      const kit = inc.attachments?.find((a) => a.type === "application/pdf" || a.type.startsWith("image/"));
      if (!rateCard.length && kit && !run.demo) rateCard = await rateCardFromFile(kit).catch(() => []);
      const email = inc.from && inc.from !== inc.deal.email ? inc.from : (inc.deal.email ?? "");
      await withDeal(runId, inc.deal.id, (d, out) => {
        d.manager = { name: null, email, rateCard, byWords: answeredFor.byWords };
        pushEvent(out, { kind: "manager_replied", dealId: d.id, detail: `${d.creatorName}: ${email}` });
      });
    }
    // An invoice attached to the email is read like one uploaded in the hub.
    const attached = inc.attachments?.find((a) => a.type === "application/pdf" || a.type.startsWith("image/"));
    if (attached && inc.deal.production?.results?.invoice.status === "requested") {
      await kvSet("portalFiles", `${inc.deal.id}:invoice`, { name: attached.name, type: attached.type, data: attached.data, at: now().toISOString() });
    }

    const fresh = (await getRun(runId))!;
    const deal = fresh.outreach!.deals.find((d) => d.id === inc.deal.id)!;
    // After the deal is agreed, the producer handles the conversation.
    if (deal.production && (await productionInbound(runId, deal.id, inc.text))) continue;
    const ctx = dealContext(fresh, deal);
    if (!ctx) continue;

    let analysis;
    // Jev first: a simple reply it's sure about (and trusted with) needs no Claude call.
    const sieve = await sieveReply(inc.text, { demo: fresh.demo }).catch(() => ({ pick: null, settle: false }));
    try {
      if (sieve.settle && sieve.pick) {
        analysis = settledAnalysis(sieve.pick.cls, inc.text);
      } else {
        benchmarks ??= await benchmarksFor(fresh.workspaceId, fresh.outreach!.settings.currency).catch(() => null);
        analysis = await engine.analyzeReply({ ...ctx, inbound: inc.text, benchmark: benchmarks ? rateHint(benchmarks, deal.tier) : null });
        await recordAgreement(sieve.pick, analysis.classification);
      }
    } catch (err) {
      console.error("analyzeReply failed", err);
      analysis = {
        classification: "other" as const,
        summary: inc.text.slice(0, 200),
        proposedRate: null,
        action: "escalate" as const,
        reply: null,
        escalationReason: null,
        recommendation: null,
      };
    }
    const decision = decideReply({ analysis, inboundText: inc.text, tier: deal.tier, settings: fresh.outreach!.settings, locale: fresh.locale });

    await withDeal(runId, deal.id, (d, out) => {
      d.lastClassification = analysis.classification;
      if (analysis.proposedRate) d.proposedRate = analysis.proposedRate;
      if (decision.proposedRate) d.proposedRate = decision.proposedRate;
      d.status = decision.status;
      d.escalation = decision.escalation;
      if (decision.agreedRate) d.agreedRate = decision.agreedRate;
      if (decision.status === "opted_out" || decision.status === "declined") {
        d.messages.forEach((m) => {
          if (m.direction === "out" && (m.status === "scheduled" || m.status === "awaiting_approval")) m.status = "cancelled";
        });
      }
      if (decision.sendReply && analysis.reply) {
        const g = gate(out.settings.autonomy.reply, out.settings, now(), timeScale(fresh).hour);
        const subject = inc.subject.toLowerCase().startsWith("re:") ? inc.subject : `Re: ${inc.subject}`;
        d.messages.push(newMessage({ direction: "out", kind: "reply", subject, body: composeBody(analysis.reply, out.settings, null), status: g.status, sendAt: g.sendAt }));
        pushEvent(out, { kind: "drafted", dealId: d.id, detail: d.creatorName });
      }
      const kind = ({ needs_you: "escalated", agreed: "agreed", declined: "declined", opted_out: "opted_out" } as const)[
        decision.status as "needs_you" | "agreed" | "declined" | "opted_out"
      ];
      if (kind) pushEvent(out, { kind, dealId: d.id, detail: d.creatorName });
    });
  }
}

async function followUps(runId: string, engine: OutreachEngine, scale: { day: number; hour: number }) {
  const run = (await getRun(runId))!;
  const o = run.outreach!;
  // No reminders to creators while the person is away (they'd reply to no one).
  if (run.workspaceId && isAway(await getWorkspace(run.workspaceId))) return;
  for (const deal of o.deals) {
    if (noResponseDue(deal, scale.day)) {
      await withDeal(runId, deal.id, (d, out) => {
        d.status = "no_response";
        pushEvent(out, { kind: "no_response", dealId: d.id, detail: d.creatorName });
      });
      continue;
    }
    const due = followUpDueAt(deal, o.settings, scale.day);
    if (!due || due > now()) continue;
    const ctx = dealContext(run, deal);
    if (!ctx) continue;
    let draft;
    try {
      draft = await engine.draftFollowUp({ ...ctx, number: deal.followUpsSent + 1 });
    } catch (err) {
      console.error("draftFollowUp failed", err);
      continue;
    }
    await withDeal(runId, deal.id, (d, out) => {
      if (followUpDueAt(d, out.settings, scale.day) === null) return; // state moved on meanwhile
      const g = gate(out.settings.autonomy.followUp, out.settings, now(), scale.hour);
      d.messages.push(
        newMessage({ direction: "out", kind: "followup", subject: draft.subject, body: composeBody(draft.body, out.settings, legalFooter(d.language, d.emailSource, footerOpts(run, d, out.settings))), status: g.status, sendAt: g.sendAt }),
      );
      pushEvent(out, { kind: "follow_up", dealId: d.id, detail: d.creatorName });
    });
  }
}

/** Ticks every run with active outreach. Called by the background timer or a cron job. */
export async function tickAll() {
  // Once a day, an encrypted copy of all data to the backup bucket (when one is set up).
  await import("../backup").then((b) => b.dailyBackup()).catch(async (err) => (await import("../monitoring")).reportError(err, { where: "daily backup" }));
  const { listActiveOutreachRunIds } = await import("../store");
  for (const id of await listActiveOutreachRunIds()) await tick(id);
  const { dailyDigests } = await import("../calendar/digest");
  await dailyDigests().catch((err) => reportError(err, { where: "daily digests" }));
  const { decisionDigests } = await import("../decisions/digest");
  await decisionDigests().catch((err) => reportError(err, { where: "decision digests" }));
  const { retentionSweep } = await import("../privacy");
  await retentionSweep().catch((err) => reportError(err, { where: "retention" }));
}
