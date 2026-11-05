// What the chat can do. Every tool calls an existing function of the agent, so the
// chat and the buttons in the preview always do the same thing. Approving
// agreements, payments and outgoing messages is not here on purpose: the chat
// returns those as cards for the person to click.
import { prepareRound, RoundError } from "../agent/pipeline";
import { freshClientFeedback, isRunning, type Run } from "../agent/schemas";
import { ActionError, applyAction } from "../outreach/actions";
import { defaultSettings } from "../outreach/policy";
import { startOutreach } from "../outreach/runner";
import { buildRoster } from "../creators";
import { benchmarksFor } from "../benchmarks";
import { forecast as computeForecast, offerCurrency } from "../benchmarks/forecast";
import { createShare, shareUrl } from "../share";
import { siteUrl } from "../site";
import { getRun, updateRun } from "../store";
import { getClient } from "../workspace";
import type { ChatCard } from "./schemas";

export type ToolContext = {
  runId: string;
  locale: "pl" | "en";
  /** Background work to start after the reply is saved (new rounds…). */
  work: (() => Promise<void>)[];
  cards: ChatCard[];
  /** Where the app is served, for links (the share-link tool). */
  origin?: string;
  /** Demo only: a short pause after each step so the progress is visible. */
  pace?: () => Promise<void>;
  /** The person's latest message: giving the agent more room needs their own words for it. */
  personText?: string;
};

/** Records a step of the current turn; the chat shows it live. */
export async function recordStep(ctx: ToolContext, text: string) {
  const at = new Date().toISOString();
  await updateRun(ctx.runId, (r) => {
    const done = (r.chatActivity ?? []).map((s) => ({ ...s, done: true }));
    r.chatActivity = [...done, { text, at, done: false }];
  });
  await ctx.pace?.();
}

const t = (ctx: ToolContext, pl: string, en: string) => (ctx.locale === "pl" ? pl : en);
const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ł/g, "l").trim();

function findCampaign(run: Run, ref: string) {
  const active = run.campaigns.filter((c) => !c.archived);
  return active.find((c) => c.id === ref) ?? active.find((c) => norm(c.name).includes(norm(ref)) || norm(ref).includes(norm(c.name)));
}

function findCreators(run: Run, names: string[] | "liked") {
  const active = run.creators.filter((c) => !c.archived);
  if (names === "liked") return active.filter((c) => c.vote === "up");
  // Exact names first: "Ola" must not also pick "Pola". Partial names only when nothing matches exactly.
  return [
    ...new Set(
      names.flatMap((n) => {
        const exact = active.filter((c) => norm(c.name) === norm(n));
        return exact.length ? exact : active.filter((c) => norm(c.name).includes(norm(n)));
      }),
    ),
  ];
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

const rawTools = {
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
      const why: Record<string, [string, string]> = {
        unverified: ["najpierw potwierdź adres e-mail (link jest w skrzynce)", "confirm your email first (the link is in your inbox)"],
        read_only: ["konto jest w trybie tylko do odczytu (sprawdź Plan i płatności)", "the account is read-only (see Plan and billing)"],
        trial_limit: ["w okresie próbnym marka może prowadzić rozmowy z maks. 20 twórcami", "on the trial a brand can talk to at most 20 creators"],
        mailbox_not_configured: ["brak skrzynki do wysyłki (podłącz ją w Integracjach)", "no mailbox to send from (connect one in Integrations)"],
      };
      const reason = why[(err as Error).message] ?? [(err as Error).message, (err as Error).message];
      return t(ctx, `Nie udało się zacząć rozmów: ${reason[0]}.`, `Couldn't start the conversations: ${reason[1]}.`);
    }
    return t(
      ctx,
      `Przekazano do rozmów: ${creators.map((c) => c.name).join(", ")}. Pierwsze maile poczekają na Twoją akceptację w „Do decyzji” (albo wyjdą zgodnie z Twoimi ustawieniami).`,
      `Conversations started with: ${creators.map((c) => c.name).join(", ")}. First emails wait for your approval in "To decide" (or follow your settings).`,
    );
  },

  async update_limits(
    ctx: ToolContext,
    input: { tier: "nano" | "micro" | "mid" | "macro" | null; maxFee: number | null; dailyLimit: number | null; vetoHours: number | null },
  ) {
    const run = (await getRun(ctx.runId))!;
    if (!run.outreach) return t(ctx, "Rozmowy z twórcami jeszcze nie ruszyły w tej kampanii.", "Conversations with creators haven't started in this campaign yet.");
    const s = structuredClone(run.outreach.settings);
    if (input.tier && input.maxFee !== null) s.rateLimits[input.tier] = Math.max(0, input.maxFee);
    if (input.dailyLimit !== null) s.dailyLimit = Math.min(200, Math.max(1, Math.round(input.dailyLimit)));
    if (input.vetoHours !== null) s.vetoHours = Math.min(72, Math.max(0, input.vetoHours));
    // Tightening is always fine. Loosening (a higher fee or daily limit, a shorter veto window) only
    // when the person wrote that value themselves, so nothing the agent read elsewhere can widen its own limits.
    const old = run.outreach.settings;
    const said = (n: number) => saidNumbers(ctx.personText ?? "").includes(n);
    const looser = [
      ...(input.tier && s.rateLimits[input.tier] > old.rateLimits[input.tier] ? [s.rateLimits[input.tier]] : []),
      ...(s.dailyLimit > old.dailyLimit ? [s.dailyLimit] : []),
      ...(s.vetoHours < old.vetoHours ? [s.vetoHours] : []),
    ];
    if (looser.some((n) => !said(n))) {
      return t(
        ctx,
        "Ta zmiana daje agentowi więcej swobody, więc potrzebuję jej wprost od Ciebie: napisz dokładną wartość (np. „limit dla mikro 4000 zł”) albo zmień ją w Ramach negocjacji.",
        "This change gives the agent more room, so I need it from you directly: write the exact value (e.g. \"micro limit 4000\") or change it in the negotiation settings.",
      );
    }
    await applyAction(ctx.runId, { action: "settings", settings: s });
    return t(ctx, "Ramy zaktualizowane.", "Limits updated.");
  },

  /** A clarifying question with answers to click; the person's pick comes back as their next message. */
  async ask_choice(ctx: ToolContext, input: { question: string; options: string[] }) {
    const options = [...new Set(input.options.map((o) => o.trim()).filter(Boolean))].slice(0, 5);
    if (options.length < 2) return t(ctx, "Potrzebuję co najmniej dwóch odpowiedzi do wyboru.", "I need at least two answers to choose from.");
    ctx.cards.push({ kind: "choice", id: `ask:${Date.now().toString(36)}`, target: "chat", title: input.question.slice(0, 200), options: options.map((label, i) => ({ id: String(i + 1), label: label.slice(0, 120) })), other: true, skip: false });
    return t(ctx, "Pytanie z odpowiedziami do kliknięcia jest pod Twoją odpowiedzią.", "The question with answers to click is under your reply.");
  },

  async pause(ctx: ToolContext) {
    try {
      await applyAction(ctx.runId, { action: "pause" });
      return t(ctx, "Wstrzymano całą wysyłkę.", "All sending paused.");
    } catch (err) {
      return err instanceof ActionError ? t(ctx, "Rozmowy z twórcami nie ruszyły w tej kampanii.", "Conversations haven't started here.") : String(err);
    }
  },

  async resume(ctx: ToolContext) {
    try {
      await applyAction(ctx.runId, { action: "resume" });
      return t(ctx, "Wznowiono pracę.", "Resumed.");
    } catch (err) {
      return err instanceof ActionError ? t(ctx, "Rozmowy z twórcami nie ruszyły w tej kampanii.", "Conversations haven't started here.") : String(err);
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

  /** A link for the agency's client: the plan in the agency's colours, with 👍/👎 and comments. */
  async share_link(ctx: ToolContext, input: { showPrices: boolean }) {
    const run = (await getRun(ctx.runId))!;
    if (!run.workspaceId) return t(ctx, "Ta kampania nie jest przypisana do agencji.", "This campaign isn't assigned to an agency.");
    if (!run.campaigns.some((c) => !c.archived)) return t(ctx, "Najpierw muszę przygotować kampanie.", "I need to prepare the campaigns first.");
    const { token } = await createShare({ runId: run.id, workspaceId: run.workspaceId, createdBy: "chat", showPrices: input.showPrices, showResults: true });
    const url = shareUrl(ctx.origin ?? siteUrl, run.locale, token);
    ctx.cards.push({ kind: "link", title: t(ctx, "Link dla klienta", "Link for the client"), url });
    ctx.cards.push({ kind: "copy", title: t(ctx, "Do skopiowania", "To copy"), text: url });
    return t(
      ctx,
      `Gotowe: link ważny 30 dni, ${input.showPrices ? "z cenami" : "bez cen"}. Klient oceni kampanie i twórców bez zakładania konta, a jego uwagi zobaczysz w zakładce Klient.`,
      `Done: the link works for 30 days, ${input.showPrices ? "with prices" : "without prices"}. Your client can rate campaigns and creators without an account; their feedback shows up in the Client tab.`,
    );
  },

  /** "Have we worked with X?": the agency's creator database across all clients. */
  async find_creator(ctx: ToolContext, input: { name: string }) {
    const run = (await getRun(ctx.runId))!;
    if (!run.workspaceId) return t(ctx, "Ta kampania nie jest przypisana do agencji.", "This campaign isn't assigned to an agency.");
    const q = norm(input.name);
    const matches = (await buildRoster(run.workspaceId)).filter((e) => norm(e.name).includes(q) || e.profiles.some((p) => norm(p.url).includes(q))).slice(0, 3);
    if (!matches.length) return t(ctx, `W bazie agencji nie ma twórcy „${input.name}”.`, `There's no "${input.name}" in the agency's creator database.`);
    const lines = matches.map((e) => {
      const deals = e.appearances.filter((a) => a.dealId);
      const last = deals.at(-1);
      const clients = e.clients.map((c) => c.name).join(", ") || "—";
      const fee = last?.fee ? ` ${last.fee.amount} ${last.fee.currency}` : "";
      ctx.cards.push({ kind: "link", title: e.name, url: `${(ctx.origin ?? siteUrl).replace(/\/$/, "")}/${ctx.locale}/app/creators/${e.key}` });
      return t(
        ctx,
        `${e.name}: ${e.appearances.length} kampanii (${clients})${deals.length ? `, rozmowy: ${deals.length}, ostatnio: ${last?.dealStatus}${fee}` : ", jeszcze bez kontaktu"}${e.label ? `, ocena: ${e.label}` : ""}${e.blacklisted ? ", NA CZARNEJ LIŚCIE" : ""}.`,
        `${e.name}: ${e.appearances.length} campaigns (${clients})${deals.length ? `, conversations: ${deals.length}, latest: ${last?.dealStatus}${fee}` : ", not contacted yet"}${e.label ? `, rating: ${e.label}` : ""}${e.blacklisted ? ", BLACKLISTED" : ""}.`,
      );
    });
    return lines.join("\n");
  },

  /** "What does N buy?": creators from the plan within budget, reach and sales ranges. Saved as the offer's budget. */
  async forecast(ctx: ToolContext, input: { budget: number }) {
    const run = (await getRun(ctx.runId))!;
    if (!run.creators.some((c) => !c.archived)) return t(ctx, "Najpierw muszę dobrać twórców do planu.", "I need to find creators for the plan first.");
    const budget = Math.max(1, Math.round(input.budget));
    const currency = offerCurrency(run);
    const f = computeForecast(run, budget, await benchmarksFor(run.workspaceId, currency));
    await updateRun(ctx.runId, (r) => {
      r.offer = { budget, currency, showToClient: r.offer?.showToClient ?? false, updatedAt: new Date().toISOString() };
    });
    const loc = ctx.locale === "pl" ? "pl-PL" : "en-GB";
    const money = (n: number) => new Intl.NumberFormat(loc, { style: "currency", currency, maximumFractionDigits: 0 }).format(n);
    const compact = (n: number) => new Intl.NumberFormat(loc, { notation: "compact", maximumFractionDigits: 1 }).format(n);
    if (!f.creators.length) return t(ctx, `Za ${money(budget)} nie zmieści się żaden twórca z planu.`, `No creator from the plan fits ${money(budget)}.`);
    const tiers = f.byTier.map((x) => `${x.tier} × ${x.count}`).join(", ");
    const sales = f.revenue
      ? t(ctx, ` Sprzedaż z kodów: ${money(f.revenue.low)}–${money(f.revenue.high)} (z Waszej historii).`, ` Sales from codes: ${money(f.revenue.low)}–${money(f.revenue.high)} (from your history).`)
      : t(ctx, " Sprzedaży jeszcze nie prognozuję: za mało współprac z wynikami.", " No sales forecast yet: too few collaborations with results.");
    const market = f.basis.marketTiers.length ? t(ctx, ` Dla ${f.basis.marketTiers.join(", ")} użyłem szacunków rynkowych.`, ` Market estimates used for ${f.basis.marketTiers.join(", ")}.`) : "";
    return t(
      ctx,
      `Za ${money(budget)}: ${f.creators.length} twórców (${tiers}) za ${money(f.spend)}, ok. ${compact(f.views.low)}–${compact(f.views.high)} wyświetleń${f.cpm !== null ? `, CPM ok. ${money(f.cpm)}` : ""}.${sales}${market} Szczegóły i przełącznik „pokaż klientowi” są w karcie „Budżet i prognoza” nad planem.`,
      `For ${money(budget)}: ${f.creators.length} creators (${tiers}) for ${money(f.spend)}, about ${compact(f.views.low)}–${compact(f.views.high)} views${f.cpm !== null ? `, CPM about ${money(f.cpm)}` : ""}.${sales}${market} Details and the "show to client" switch are in the "Budget and forecast" card above the plan.`,
    );
  },

  /** The client-facing PDF: plan, creators, feedback and results in the agency's colours. */
  async client_report(ctx: ToolContext) {
    const run = (await getRun(ctx.runId))!;
    if (!run.campaigns.some((c) => !c.archived)) return t(ctx, "Najpierw muszę przygotować kampanie.", "I need to prepare the campaigns first.");
    const url = `${(ctx.origin ?? siteUrl).replace(/\/$/, "")}/${ctx.locale}/app/${run.id}/report?from=results`;
    ctx.cards.push({ kind: "link", title: t(ctx, "Raport PDF dla klienta", "PDF report for the client"), url });
    return t(
      ctx,
      "Raport jest gotowy: plan, twórcy, uwagi klienta i wyniki w barwach agencji. Otwórz go i kliknij „Pobierz PDF”. Ceny dodasz jednym przełącznikiem.",
      "The report is ready: plan, creators, client feedback and results in your agency's colours. Open it and click \"Download PDF\". Prices are one toggle away.",
    );
  },

  /** Works the client's 👍/👎 and comments into the plan. */
  async apply_client_feedback(ctx: ToolContext) {
    const run = (await getRun(ctx.runId))!;
    const fresh = freshClientFeedback(run);
    const items = [...fresh.campaigns.map((c) => ({ kind: "campaign" as const, item: c })), ...fresh.creators.map((c) => ({ kind: "creator" as const, item: c }))];
    if (!items.length) return t(ctx, "Klient nie zostawił nowych uwag.", "The client hasn't left any new feedback.");
    const mark = (v: string | null) => (v === "up" ? "👍" : v === "down" ? "👎" : "💬");
    const lines = items.map(({ kind, item }) => {
      const f = item.clientFeedback!;
      const what = kind === "campaign" ? t(ctx, "Kampania", "Campaign") : t(ctx, "Twórca", "Creator");
      return `${what} „${item.name}”: ${mark(f.vote)}${f.comment ? ` ${f.comment}` : ""}`;
    });
    const now = new Date().toISOString();
    // The client's thumbs become the plan's votes where the agency hasn't decided yet.
    await updateRun(ctx.runId, (r) => {
      for (const { kind, item } of items) {
        const x = (kind === "campaign" ? r.campaigns : r.creators).find((i) => i.id === item.id);
        if (x && x.vote === null && x.clientFeedback?.vote) {
          x.vote = x.clientFeedback.vote;
          x.reason = x.clientFeedback.vote === "down" ? x.clientFeedback.comment : null;
        }
      }
      r.clientFeedbackAppliedAt = now;
    });
    const needsRound = items.some(({ item }) => item.clientFeedback!.vote === "down" || item.clientFeedback!.comment);
    if (!needsRound) {
      return t(ctx, `Przeniosłem 👍 klienta do planu (${items.length}). Nic nie trzeba zmieniać.`, `Copied the client's 👍 into the plan (${items.length}). Nothing to change.`);
    }
    const scope = fresh.campaigns.some((c) => c.clientFeedback!.vote === "down" || c.clientFeedback!.comment) ? "campaigns" : "creators";
    try {
      ctx.work.push(await prepareRound(ctx.runId, { mode: "instruction", text: `${t(ctx, "Uwagi klienta", "Client feedback")}:\n${lines.join("\n")}`, scope }));
    } catch (err) {
      return roundError(ctx, err);
    }
    return t(
      ctx,
      `Uwzględniam uwagi klienta (${items.length}) i przebudowuję ${scope === "campaigns" ? "kampanie" : "listę twórców"}. To, co klient polubił, zostaje.`,
      `Working in the client's feedback (${items.length}) and rebuilding the ${scope === "campaigns" ? "campaigns" : "creator list"}. What the client liked stays.`,
    );
  },
};

type Tools = typeof rawTools;

/** The step each tool shows in the chat while it runs. */
const STEP_LABELS: { [K in keyof Tools]: (input: Parameters<Tools[K]>[1]) => [pl: string, en: string] } = {
  get_status: () => ["Sprawdzam stan kampanii", "Checking the campaign"],
  refine_plan: (i) =>
    i.scope === "brand"
      ? ["Poprawiam profil marki", "Updating the brand profile"]
      : i.scope === "campaigns"
        ? ["Przebudowuję kampanie", "Rebuilding the campaigns"]
        : ["Dobieram nowych twórców", "Finding new creators"],
  add_creators: (i) => [`Szukam twórców (${i.count})`, `Finding creators (${i.count})`],
  vote: (i) => [`Oznaczam: ${i.name}`, `Marking: ${i.name}`],
  hand_over: () => ["Przekazuję twórców do rozmów", "Starting conversations with creators"],
  update_limits: () => ["Zmieniam ramy negocjacji", "Updating negotiation limits"],
  ask_choice: () => ["Dopytuję", "Asking to clarify"],
  pause: () => ["Wstrzymuję wysyłkę", "Pausing sending"],
  resume: () => ["Wznawiam wysyłkę", "Resuming sending"],
  client_update: () => ["Piszę aktualizację dla klienta", "Writing the client update"],
  share_link: () => ["Tworzę link dla klienta", "Creating the client link"],
  apply_client_feedback: () => ["Czytam uwagi klienta", "Reading the client feedback"],
  client_report: () => ["Składam raport PDF", "Putting the PDF report together"],
  find_creator: (i) => [`Szukam w bazie twórców: ${i.name}`, `Searching the creator database: ${i.name}`],
  forecast: (i) => [`Liczę prognozę dla budżetu ${i.budget}`, `Forecasting for a budget of ${i.budget}`],
};

/** Every tool records its step first, so the chat can show what the agent is doing. */
export const tools = Object.fromEntries(
  Object.entries(rawTools).map(([name, fn]) => [
    name,
    async (ctx: ToolContext, input?: unknown) => {
      const [pl, en] = (STEP_LABELS[name as keyof Tools] as (i: unknown) => [string, string])(input);
      await recordStep(ctx, t(ctx, pl, en));
      return (fn as (c: ToolContext, i?: unknown) => Promise<string>)(ctx, input);
    },
  ]),
) as Tools;

function roundError(ctx: ToolContext, err: unknown) {
  if (err instanceof RoundError) {
    const map: Record<string, [string, string]> = {
      busy: ["Agent jeszcze pracuje nad poprzednim poleceniem. Spróbuj za chwilę.", "The agent is still working on the previous request. Try again in a moment."],
      no_brand: ["Najpierw muszę skończyć analizę marki.", "I need to finish the brand analysis first."],
      campaign_not_found: ["Nie znalazłem tej kampanii.", "Couldn't find that campaign."],
      ai_budget: ["Firma wykorzystała miesięczny limit kosztów AI, więc nowe wyszukiwanie czeka. Trwające rozmowy z twórcami idą dalej. Limit zmienia administrator.", "The company used its monthly AI cost limit, so new research waits. Conversations already under way continue. An admin can change the limit."],
    };
    const m = map[err.message];
    return m ? t(ctx, m[0], m[1]) : err.message;
  }
  throw err;
}

export const runIsWorking = (run: Run) => isRunning(run.status);

/** Numbers a person wrote ("4 000", "4000 zł", "4 tys.", "2h"), as plain values. */
export function saidNumbers(text: string): number[] {
  return [...text.matchAll(/(\d{1,3}(?:[ \u00a0.,]\d{3})+|\d+)(?:[.,](\d{1,2}))?(\s?(?:tys\.?|k)(?![a-ząćęłńóśźż]))?/gi)].map((m) => {
    const n = Number(m[1].replace(/[ \u00a0.,]/g, "")) + (m[2] ? Number(`0.${m[2]}`) : 0);
    return m[3] ? n * 1000 : n;
  });
}
