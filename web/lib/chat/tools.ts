// What the chat can do. Every tool calls an existing function of the agent, so the
// chat and the buttons in the preview always do the same thing. Approving
// agreements, payments and outgoing messages is not here on purpose: the chat
// returns those as cards for the person to click.
import { prepareRound, RoundError } from "../agent/pipeline";
import { isRunning, type Run } from "../agent/schemas";
import { ActionError, applyAction } from "../outreach/actions";
import { defaultSettings } from "../outreach/policy";
import { startOutreach } from "../outreach/runner";
import { getRun, updateRun } from "../store";
import { getClient } from "../workspace";
import type { ChatCard } from "./schemas";

export type ToolContext = {
  runId: string;
  locale: "pl" | "en";
  /** Background work to start after the reply is saved (new rounds…). */
  work: (() => Promise<void>)[];
  cards: ChatCard[];
  /** For tests and the share-link tool (stage C). */
  origin?: string;
};

const t = (ctx: ToolContext, pl: string, en: string) => (ctx.locale === "pl" ? pl : en);
const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ł/g, "l").trim();

function findCampaign(run: Run, ref: string) {
  const active = run.campaigns.filter((c) => !c.archived);
  return active.find((c) => c.id === ref) ?? active.find((c) => norm(c.name).includes(norm(ref)) || norm(ref).includes(norm(c.name)));
}

function findCreators(run: Run, names: string[] | "liked") {
  const active = run.creators.filter((c) => !c.archived);
  if (names === "liked") return active.filter((c) => c.vote === "up");
  return active.filter((c) => names.some((n) => norm(c.name).includes(norm(n))));
}

/** Cards for everything that waits for a click. */
export function pendingCards(run: Run, locale: "pl" | "en"): ChatCard[] {
  const cards: ChatCard[] = [];
  for (const d of run.outreach?.deals ?? []) {
    for (const m of d.messages) {
      if (m.status === "awaiting_approval") {
        cards.push({ kind: "approve_message", dealId: d.id, messageId: m.id, title: d.creatorName, preview: m.body.slice(0, 160) });
      }
    }
    const task = d.production?.task;
    if (task?.kind === "approve_contract") cards.push({ kind: "approve_contract", dealId: d.id, title: d.creatorName });
    if (task?.kind === "pay_invoice") cards.push({ kind: "pay_invoice", dealId: d.id, title: d.creatorName, amount: task.note });
    if (d.status === "needs_you" && d.escalation) {
      cards.push({ kind: "escalation", dealId: d.id, title: d.creatorName, summary: d.escalation.summary || d.escalation.recommendation });
    }
  }
  void locale;
  return cards.slice(0, 6);
}

/** A compact description of the campaign for the model and for "status". */
export function describeRun(run: Run) {
  const active = run.campaigns.filter((c) => !c.archived);
  return {
    status: run.status,
    round: run.round,
    brand: run.brand ? { name: run.brand.name, summary: run.brand.summary, audience: run.brand.audience.description, segment: run.brand.priceSegment } : null,
    campaigns: active.map((c) => ({
      id: c.id,
      name: c.name,
      label: c.label,
      vote: c.vote,
      clientVote: (c as { clientFeedback?: { vote: string } }).clientFeedback?.vote ?? null,
      creators: run.creators
        .filter((x) => x.campaignId === c.id && !x.archived)
        .map((x) => ({ name: x.name, tier: x.tier, fit: x.fitScore, vote: x.vote })),
    })),
    questions: run.questions?.items.map((q) => q.question) ?? null,
    outreach: run.outreach
      ? {
          paused: run.outreach.paused,
          deals: run.outreach.deals.map((d) => ({ creator: d.creatorName, status: d.status, stage: d.production?.stage ?? null })),
        }
      : null,
  };
}

export const tools = {
  async get_status(ctx: ToolContext) {
    const run = (await getRun(ctx.runId))!;
    ctx.cards.push(...pendingCards(run, ctx.locale));
    return JSON.stringify(describeRun(run));
  },

  async refine_plan(ctx: ToolContext, input: { instruction: string; scope: "brand" | "campaigns" | "creators" }) {
    try {
      const work =
        input.scope === "brand"
          ? await prepareRound(ctx.runId, { mode: "correction", correction: input.instruction })
          : await prepareRound(ctx.runId, { mode: "instruction", text: input.instruction, scope: input.scope });
      ctx.work.push(work);
      return t(ctx, "Uruchomiono nową rundę. Podgląd zaktualizuje się na żywo.", "Started a new round. The preview will update live.");
    } catch (err) {
      return roundError(ctx, err);
    }
  },

  async add_creators(ctx: ToolContext, input: { campaign: string; count: number; criteria: string }) {
    const run = (await getRun(ctx.runId))!;
    const campaign = findCampaign(run, input.campaign);
    if (!campaign) return t(ctx, `Nie znalazłem kampanii „${input.campaign}”.`, `Couldn't find the campaign "${input.campaign}".`);
    try {
      ctx.work.push(await prepareRound(ctx.runId, { mode: "add_creators", campaignId: campaign.id, count: input.count, criteria: input.criteria }));
      return t(ctx, `Szukam ${input.count} twórców do „${campaign.name}”.`, `Finding ${input.count} creators for "${campaign.name}".`);
    } catch (err) {
      return roundError(ctx, err);
    }
  },

  async vote(ctx: ToolContext, input: { type: "campaign" | "creator"; name: string; vote: "up" | "down" | "clear"; reason: string | null }) {
    const run = (await getRun(ctx.runId))!;
    const item = input.type === "campaign" ? findCampaign(run, input.name) : findCreators(run, [input.name])[0];
    if (!item) return t(ctx, `Nie znalazłem: ${input.name}.`, `Couldn't find: ${input.name}.`);
    await updateRun(ctx.runId, (r) => {
      const list = input.type === "campaign" ? r.campaigns : r.creators;
      const x = list.find((i) => i.id === item.id)!;
      x.vote = input.vote === "clear" ? null : input.vote;
      x.reason = input.vote === "down" ? input.reason : null;
    });
    return t(ctx, `Oznaczono: ${item.name}.`, `Marked: ${item.name}.`);
  },

  async hand_over(ctx: ToolContext, input: { creators: string[] | "liked" }) {
    const run = (await getRun(ctx.runId))!;
    const creators = findCreators(run, input.creators);
    if (!creators.length) return t(ctx, "Nie ma kogo przekazać. Najpierw oznacz twórców 👍 albo podaj nazwy.", "Nobody to hand over. Thumbs-up some creators first or name them.");
    if (!run.brand) return t(ctx, "Najpierw muszę skończyć analizę marki.", "I need to finish the brand analysis first.");
    const client = run.clientId ? await getClient(run.clientId) : null;
    const currency = run.campaigns.find((c) => !c.archived)?.budget.currency ?? (run.locale === "pl" ? "PLN" : "EUR");
    const settings = run.outreach?.settings ?? client?.settings ?? defaultSettings({ brand: run.brand, currency, locale: run.locale });
    try {
      await startOutreach(ctx.runId, creators.map((c) => c.id), settings);
    } catch (err) {
      return t(ctx, `Nie udało się uruchomić Negocjatora: ${(err as Error).message}.`, `Couldn't start the Negotiator: ${(err as Error).message}.`);
    }
    return t(
      ctx,
      `Przekazano Negocjatorowi: ${creators.map((c) => c.name).join(", ")}. Pierwsze maile wychodzą według ram (okno weta lub akceptacja).`,
      `Handed over to the Negotiator: ${creators.map((c) => c.name).join(", ")}. First emails follow your limits (veto window or approval).`,
    );
  },

  async update_limits(
    ctx: ToolContext,
    input: { tier: "nano" | "micro" | "mid" | "macro" | null; maxFee: number | null; dailyLimit: number | null; vetoHours: number | null },
  ) {
    const run = (await getRun(ctx.runId))!;
    if (!run.outreach) return t(ctx, "Negocjator jeszcze nie działa w tej kampanii.", "The Negotiator isn't running in this campaign yet.");
    const s = structuredClone(run.outreach.settings);
    if (input.tier && input.maxFee !== null) s.rateLimits[input.tier] = Math.max(0, input.maxFee);
    if (input.dailyLimit !== null) s.dailyLimit = Math.min(200, Math.max(1, Math.round(input.dailyLimit)));
    if (input.vetoHours !== null) s.vetoHours = Math.min(72, Math.max(0, input.vetoHours));
    await applyAction(ctx.runId, { action: "settings", settings: s });
    return t(ctx, "Ramy zaktualizowane.", "Limits updated.");
  },

  async pause(ctx: ToolContext) {
    try {
      await applyAction(ctx.runId, { action: "pause" });
      return t(ctx, "Wstrzymano całą wysyłkę.", "All sending paused.");
    } catch (err) {
      return err instanceof ActionError ? t(ctx, "Negocjator nie działa w tej kampanii.", "The Negotiator isn't running here.") : String(err);
    }
  },

  async resume(ctx: ToolContext) {
    try {
      await applyAction(ctx.runId, { action: "resume" });
      return t(ctx, "Wznowiono pracę.", "Resumed.");
    } catch (err) {
      return err instanceof ActionError ? t(ctx, "Negocjator nie działa w tej kampanii.", "The Negotiator isn't running here.") : String(err);
    }
  },

  /** Factual status update for the brand's team, built from the data (no made-up numbers). */
  async client_update(ctx: ToolContext) {
    const run = (await getRun(ctx.runId))!;
    const pl = ctx.locale === "pl";
    const active = run.campaigns.filter((c) => !c.archived);
    const liked = active.filter((c) => c.vote === "up");
    const deals = run.outreach?.deals ?? [];
    const lines = [
      pl ? `Cześć! Krótka aktualizacja kampanii dla ${run.brand?.name ?? "marki"}:` : `Hi! A quick update on the ${run.brand?.name ?? "brand"} campaign:`,
      pl
        ? `• Koncepcje: ${active.length}${liked.length ? ` (rekomendujemy: ${liked.map((c) => `„${c.name}”`).join(", ")})` : ""}.`
        : `• Concepts: ${active.length}${liked.length ? ` (we recommend: ${liked.map((c) => `"${c.name}"`).join(", ")})` : ""}.`,
      pl ? `• Twórcy w planie: ${run.creators.filter((c) => !c.archived).length}.` : `• Creators in the plan: ${run.creators.filter((c) => !c.archived).length}.`,
    ];
    if (deals.length) {
      const agreed = deals.filter((d) => d.status === "agreed").length;
      const published = deals.filter((d) => d.production?.stage === "published").length;
      lines.push(pl ? `• Rozmowy z twórcami: ${deals.length}, dogadane: ${agreed}, opublikowane: ${published}.` : `• Creator conversations: ${deals.length}, agreed: ${agreed}, published: ${published}.`);
    }
    lines.push(pl ? "Daj znać, jeśli chcesz coś zmienić." : "Let us know if you'd like any changes.");
    const text = lines.join("\n");
    ctx.cards.push({ kind: "copy", title: pl ? "Wiadomość do klienta" : "Message for the client", text });
    return text;
  },
};

function roundError(ctx: ToolContext, err: unknown) {
  if (err instanceof RoundError) {
    const map: Record<string, [string, string]> = {
      busy: ["Agent jeszcze pracuje nad poprzednim poleceniem. Spróbuj za chwilę.", "The agent is still working on the previous request. Try again in a moment."],
      no_brand: ["Najpierw muszę skończyć analizę marki.", "I need to finish the brand analysis first."],
      campaign_not_found: ["Nie znalazłem tej kampanii.", "Couldn't find that campaign."],
    };
    const m = map[err.message];
    return m ? t(ctx, m[0], m[1]) : err.message;
  }
  throw err;
}

export const runIsWorking = (run: Run) => isRunning(run.status);
