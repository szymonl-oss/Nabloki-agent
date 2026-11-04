import { aiConfigured } from "./providers";
import { campaignsCard } from "../chat/choices";
import { chatMessage } from "../chat/message";
import { randomUUID } from "node:crypto";
import { createHash } from "node:crypto";
import type { BrandProfile } from "./schemas";
import { kvGet, kvSet } from "../kv";
import { budgetState } from "./usage";
import { getWorkspace } from "../workspace";
import { withUsageScope } from "./usage";
import { claudeEngine } from "./claude-engine";
import { demoEngine } from "./demo-engine";
import { AgentError, type Emit, type Engine } from "./engine";
import { creatorKeys, verifyCreators, type VerifiedCreator } from "./verify";
import { isRunning, type Campaign, type Creator, type Run } from "./schemas";
import { createRun, getRun, updateRun } from "../store";
import { brandMemory, isOptedOut } from "./memory";

export const FIRST_ROUND_CAMPAIGNS = 4;
export const CREATORS_PER_CAMPAIGN = 10;
export const MORE_CREATORS = 5;
export const NEW_CAMPAIGNS_ON_MORE = 2;
const MAX_EVENTS = 200;

export const isDemoMode = () => process.env.NABLOKI_DEMO === "1" || !aiConfigured();

let engineOverride: Engine | null = null;
/** Tests can swap the engine. */
export function setEngineForTests(engine: Engine | null) {
  engineOverride = engine;
}
const engineFor = (run: Run) => engineOverride ?? (run.demo ? demoEngine : claudeEngine);

const shortId = () => randomUUID().replace(/-/g, "").slice(0, 12);

export async function createNewRun(input: {
  url: string;
  brief: string;
  locale: Run["locale"];
  ownerId?: string;
  workspaceId?: string;
  clientId?: string;
  writeIn?: string;
}) {
  const now = new Date().toISOString();
  const run: Run = {
    id: shortId(),
    ownerId: input.ownerId,
    workspaceId: input.workspaceId,
    clientId: input.clientId,
    locale: input.locale,
    ...(input.writeIn && input.writeIn !== input.locale ? { writeIn: input.writeIn } : {}),
    demo: isDemoMode(),
    createdAt: now,
    updatedAt: now,
    input: { url: input.url, brief: input.brief },
    status: "queued",
    error: null,
    round: 1,
    brand: null,
    pendingCampaigns: FIRST_ROUND_CAMPAIGNS,
    campaigns: [],
    creators: [],
    questions: null,
    guidance: input.brief ? [{ round: 1, kind: "answers", text: input.brief }] : [],
    events: [],
  };
  await createRun(run);
  return run;
}

function emitter(runId: string): Emit {
  return async (event) => {
    await updateRun(runId, (run) => {
      run.events.push({ ...event, at: new Date().toISOString() });
      if (run.events.length > MAX_EVENTS) run.events.splice(0, run.events.length - MAX_EVENTS);
    });
  };
}

const active = <T extends { archived: boolean }>(items: T[]) => items.filter((i) => !i.archived);

async function mapLimit<T>(items: T[], limit: number, fn: (item: T) => Promise<void>) {
  const queue = [...items];
  await Promise.all(
    Array.from({ length: Math.min(limit, queue.length) }, async () => {
      while (queue.length) await fn(queue.shift()!);
    }),
  );
}

function toCreator(v: VerifiedCreator, campaignId: string, round: number): Creator {
  return { ...v, id: shortId(), campaignId, round, archived: false, vote: null, reason: null };
}

/**
 * Brings the run to a complete state for its round: brand profile, the pending
 * campaigns, then creators for every campaign that still wants them. Every step is
 * persisted, so a failed run resumes from where it stopped.
 */
export async function fillGaps(runId: string) {
  // The AI's cost of this work is counted for the run's company.
  const owner = await getRun(runId);
  return withUsageScope(owner?.workspaceId, () => fillGapsCounted(runId), owner?.writeIn);
}

async function fillGapsCounted(runId: string) {
  const emit = emitter(runId);
  let run = await getRun(runId);
  if (!run) return;
  const engine = engineFor(run);

  try {
    if (!run.brand) {
      run = await updateRun(runId, (r) => {
        r.status = "analyzing";
        r.error = null;
      });
      await emit({ kind: "analyze_start", detail: run.input.url });
      // The same brand, link and brief analysed in the last two weeks: reuse it instead of paying again.
      const cacheKey = createHash("sha256").update(JSON.stringify([run.workspaceId ?? "", run.input.url, run.input.brief, run.locale])).digest("hex").slice(0, 32);
      const cached = run.demo ? null : await kvGet<{ at: number; brand: BrandProfile }>("brandCache", cacheKey);
      const brand = cached && Date.now() - cached.at < 14 * 86_400_000 ? cached.brand : await engine.analyzeBrand({ locale: run.locale, url: run.input.url, brief: run.input.brief }, emit);
      if (!run.demo && !cached) await kvSet("brandCache", cacheKey, { at: Date.now(), brand });
      run = await updateRun(runId, (r) => {
        r.brand = brand;
      });
      await emit({ kind: "brand_done", detail: brand.name });
    }

    if (run.pendingCampaigns > 0) {
      run = await updateRun(runId, (r) => {
        r.status = "campaigns";
        r.error = null;
      });
      await emit({ kind: "campaigns_start", count: run.pendingCampaigns });
      const all = run.campaigns;
      const drafts = await engine.generateCampaigns(
        {
          locale: run.locale,
          brand: run.brand!,
          count: run.pendingCampaigns,
          existing: active(all),
          liked: all.filter((c) => c.vote === "up"),
          disliked: all.filter((c) => c.vote === "down").map((c) => ({ item: c, reason: c.reason })),
          guidance: run.guidance,
        },
        emit,
      );
      run = await updateRun(runId, (r) => {
        for (const d of drafts) {
          r.campaigns.push({
            ...d,
            id: shortId(),
            round: r.round,
            archived: false,
            creatorsWanted: CREATORS_PER_CAMPAIGN,
            vote: null,
            reason: null,
          });
        }
        r.pendingCampaigns = 0;
        // In the chat too: the proposed campaigns as answers to tick (the same votes as in the preview).
        const ask = drafts.length ? campaignsCard(r.campaigns, r.round, r.locale) : null;
        if (ask) r.chat = [...(r.chat ?? []), chatMessage("agent", ask.text, [ask.card])].slice(-200);
      });
      await emit({ kind: "campaigns_done", count: drafts.length });
    }

    const needing = active(run.campaigns).filter((c) => c.creatorsWanted > 0);
    if (needing.length) {
      run = await updateRun(runId, (r) => {
        r.status = "creators";
        r.error = null;
      });
      await mapLimit(needing, 2, async (campaign) => {
        await findCreatorsFor(runId, campaign, engine, emit);
      });
    }

    await updateRun(runId, (r) => {
      r.status = "review";
      r.error = null;
    });
  } catch (err) {
    const message = err instanceof AgentError ? err.code : "unexpected";
    console.error(`run ${runId} failed:`, err);
    await updateRun(runId, (r) => {
      r.status = "error";
      r.error = message;
      r.events.push({ kind: "error", detail: message, at: new Date().toISOString() });
    });
  }
}

async function findCreatorsFor(runId: string, campaign: Campaign, engine: Engine, emit: Emit) {
  const run = (await getRun(runId))!;
  const forCampaign = run.creators.filter((c) => c.campaignId === campaign.id);
  await emit({ kind: "creators_start", detail: campaign.name, count: campaign.creatorsWanted });

  // Learn from earlier campaigns of the same brand: reuse ambassadors, skip the rest.
  const memory = await brandMemory(run.input.url, run.id, { workspaceId: run.workspaceId, clientId: run.clientId });
  const drafts = await engine.findCreators(
    {
      locale: run.locale,
      workspaceId: run.workspaceId,
      brand: run.brand!,
      campaign,
      count: campaign.creatorsWanted,
      liked: forCampaign.filter((c) => c.vote === "up"),
      disliked: run.creators.filter((c) => c.vote === "down").map((c) => ({ item: c, reason: c.reason })),
      exclude: [
        ...run.creators.flatMap((c) => [c.name, ...c.profiles.map((p) => p.url)]),
        ...memory.noRepeat,
        ...memory.optedOut.map((o) => o.name),
        ...memory.blacklist.flatMap((b) => [b.name, ...b.urls]),
      ],
      guidance: run.guidance,
      ambassadors: memory.ambassadors,
    },
    emit,
  );
  const blocked = new Set([...memory.noRepeat].map((n) => n.toLowerCase()));
  const allowed = drafts.filter((d) => !blocked.has(d.name.toLowerCase()) && !isOptedOut(memory, d));

  const latest = (await getRun(runId))!;
  const seen = new Set(latest.creators.flatMap((c) => creatorKeys(c)));
  const verified = latest.demo
    ? dedupeDemo(allowed, seen)
    : await verifyCreators(allowed, seen, { workspaceId: latest.workspaceId, market: latest.brand?.market.country, locale: latest.locale, competitors: latest.brand?.competitors.map((c) => c.name) ?? [] });
  const verifiedCount = verified.filter((v) => v.metricsSource === "youtube_api" || v.metricsSource === "social_api").length;

  // Re-check against the latest state: a parallel campaign may have added the same creator.
  await updateRun(runId, (r) => {
    const keys = new Set(r.creators.flatMap((c) => creatorKeys(c)));
    for (const v of verified) {
      if (creatorKeys(v).some((k) => keys.has(k))) continue;
      creatorKeys(v).forEach((k) => keys.add(k));
      r.creators.push(toCreator(v, campaign.id, r.round));
    }
    const c = r.campaigns.find((x) => x.id === campaign.id);
    if (c) c.creatorsWanted = 0;
  });
  await emit({ kind: "creators_done", detail: campaign.name, count: verified.length });
  if (verifiedCount) await emit({ kind: "verified", count: verifiedCount });
}

/** Demo creators use example.com links, so they skip the platform checks but are still deduplicated. */
function dedupeDemo(drafts: Parameters<typeof verifyCreators>[0], seen: Set<string>): VerifiedCreator[] {
  const out: VerifiedCreator[] = [];
  for (const d of drafts) {
    const v: VerifiedCreator = { ...d, profiles: d.profiles.map((p) => ({ ...p, verified: false })), metricsSource: "demo" };
    const keys = creatorKeys(v);
    if (keys.some((k) => seen.has(k))) continue;
    keys.forEach((k) => seen.add(k));
    out.push(v);
  }
  return out;
}

// ---- Rounds triggered by the person reviewing the plan ----

export type RoundRequest =
  | { mode: "more" }
  | { mode: "nothing_fits" }
  | { mode: "answers"; answers: { questionId: string; answer: string }[] }
  | { mode: "correction"; correction: string }
  | { mode: "retry" }
  // From the chat: an instruction for part of the plan, or more creators for one campaign.
  | { mode: "instruction"; text: string; scope: "campaigns" | "creators" }
  | { mode: "add_creators"; campaignId: string; count: number; criteria: string };

export class RoundError extends Error {}

/** Applies the round's state changes synchronously, then returns the work to run in the background. */
export async function prepareRound(runId: string, req: RoundRequest): Promise<() => Promise<void>> {
  const work = await prepareRoundCounted(runId, req);
  const owner = await getRun(runId);
  return () => withUsageScope(owner?.workspaceId, work, owner?.writeIn);
}

async function prepareRoundCounted(runId: string, req: RoundRequest): Promise<() => Promise<void>> {
  const current = await getRun(runId);
  if (!current) throw new RoundError("not_found");
  if (isRunning(current.status)) throw new RoundError("busy");
  // New research costs AI credits: it waits once the company used its monthly limit.
  if (!current.demo && current.workspaceId && (await budgetState(await getWorkspace(current.workspaceId))).over) throw new RoundError("ai_budget");

  if (req.mode === "retry") {
    if (current.status !== "error") throw new RoundError("nothing_to_retry");
    return () => fillGaps(runId);
  }

  if (req.mode === "instruction") {
    if (!current.brand) throw new RoundError("no_brand");
    const text = req.text.trim();
    await updateRun(runId, (r) => {
      r.round += 1;
      r.guidance.push({ round: r.round, kind: "instruction", text });
      archiveDisliked(r);
      if (req.scope === "campaigns") {
        // New campaigns in the asked direction; liked ones (and their creators) stay.
        for (const c of r.campaigns) if (!c.archived && c.vote !== "up") c.archived = true;
        for (const c of r.creators) if (r.campaigns.find((x) => x.id === c.campaignId)?.archived) c.archived = true;
        r.pendingCampaigns = Math.max(2, FIRST_ROUND_CAMPAIGNS - active(r.campaigns).length);
      } else {
        // Same campaigns, new creators; liked creators stay.
        for (const c of r.creators) if (!c.archived && c.vote !== "up") c.archived = true;
        for (const c of active(r.campaigns)) {
          const liked = r.creators.filter((x) => x.campaignId === c.id && !x.archived).length;
          c.creatorsWanted = Math.max(3, CREATORS_PER_CAMPAIGN - liked);
        }
      }
      r.status = "queued";
      r.error = null;
      r.events.push({ kind: "round", count: r.round, at: new Date().toISOString() });
    });
    return () => fillGaps(runId);
  }

  if (req.mode === "add_creators") {
    const campaign = current.campaigns.find((c) => c.id === req.campaignId && !c.archived);
    if (!campaign) throw new RoundError("campaign_not_found");
    await updateRun(runId, (r) => {
      const c = r.campaigns.find((x) => x.id === req.campaignId)!;
      c.creatorsWanted = Math.min(15, Math.max(1, req.count));
      if (req.criteria.trim()) r.guidance.push({ round: r.round, kind: "instruction", text: `${c.name}: ${req.criteria.trim()}` });
      r.status = "queued";
      r.error = null;
    });
    return () => fillGaps(runId);
  }

  if (req.mode === "nothing_fits") {
    await updateRun(runId, (r) => {
      r.status = "thinking_questions";
      r.error = null;
    });
    return () => askQuestions(runId);
  }

  if (req.mode === "more") {
    const liked = current.campaigns.filter((c) => !c.archived && c.vote === "up");
    if (liked.length === 0 && !current.creators.some((c) => !c.archived && c.vote === "up")) {
      throw new RoundError("nothing_liked");
    }
    await updateRun(runId, (r) => {
      r.round += 1;
      archiveDisliked(r);
      for (const c of active(r.campaigns)) {
        const hasLikedCreators = r.creators.some((x) => x.campaignId === c.id && !x.archived && x.vote === "up");
        if (c.vote === "up" || hasLikedCreators) c.creatorsWanted = MORE_CREATORS;
      }
      r.pendingCampaigns = liked.length ? NEW_CAMPAIGNS_ON_MORE : 0;
      r.status = "queued";
      r.events.push({ kind: "round", count: r.round, at: new Date().toISOString() });
    });
    return () => fillGaps(runId);
  }

  // answers / correction: rebuild everything that wasn't liked, using what the brand told us.
  const engine = engineFor(current);
  if (req.mode === "correction") {
    const text = req.correction.trim();
    await updateRun(runId, (r) => {
      r.status = "analyzing";
      r.error = null;
    });
    return async () => {
      try {
        const brand = await engine.applyCorrection(
          { locale: current.locale, brand: current.brand!, correction: text },
          emitter(runId),
        );
        await updateRun(runId, (r) => {
          r.brand = brand;
          r.guidance.push({ round: r.round + 1, kind: "correction", text });
          startRebuild(r);
          r.events.push({ kind: "correction", detail: text, at: new Date().toISOString() });
        });
      } catch (err) {
        console.error(`run ${runId} correction failed:`, err);
        await updateRun(runId, (r) => {
          r.status = "error";
          r.error = err instanceof AgentError ? err.code : "unexpected";
        });
        return;
      }
      await fillGaps(runId);
    };
  }

  // answers
  if (current.status !== "questions" || !current.questions) throw new RoundError("no_questions");
  const text = current.questions.items
    .map((q) => {
      const a = req.answers.find((x) => x.questionId === q.id)?.answer.trim();
      return a ? `${q.question} → ${a}` : null;
    })
    .filter(Boolean)
    .join("\n");
  if (!text) throw new RoundError("empty_answers");
  await updateRun(runId, (r) => {
    r.guidance.push({ round: r.round + 1, kind: "answers", text });
    r.questions = null;
    startRebuild(r);
  });
  return () => fillGaps(runId);
}

function archiveDisliked(r: Run) {
  for (const c of r.campaigns) if (c.vote === "down") c.archived = true;
  for (const c of r.creators) {
    const campaign = r.campaigns.find((x) => x.id === c.campaignId);
    if (c.vote === "down" || campaign?.archived) c.archived = true;
  }
}

/** New round after answers or a correction: keep only liked items and refill. */
function startRebuild(r: Run) {
  r.round += 1;
  for (const c of r.campaigns) if (c.vote !== "up") c.archived = true;
  archiveDisliked(r);
  for (const c of r.creators) if (c.vote !== "up") c.archived = true;
  const kept = active(r.campaigns);
  for (const c of kept) c.creatorsWanted = MORE_CREATORS;
  r.pendingCampaigns = Math.max(2, FIRST_ROUND_CAMPAIGNS - kept.length);
  r.status = "queued";
  r.events.push({ kind: "round", count: r.round, at: new Date().toISOString() });
}

async function askQuestions(runId: string) {
  const emit = emitter(runId);
  const run = (await getRun(runId))!;
  try {
    await emit({ kind: "questions_start" });
    const result = await engineFor(run).generateQuestions(
      {
        locale: run.locale,
        brand: run.brand!,
        dislikedCampaigns: run.campaigns.filter((c) => !c.archived && c.vote !== "up").map((c) => ({ item: c, reason: c.reason })),
        dislikedCreators: run.creators.filter((c) => !c.archived && c.vote === "down").map((c) => ({ item: c, reason: c.reason })),
        guidance: run.guidance,
      },
      emit,
    );
    await updateRun(runId, (r) => {
      r.questions = {
        pattern: result.pattern,
        items: result.questions.slice(0, 5).map((q) => ({ id: shortId(), question: q.question, hint: q.hint, options: (q.options ?? []).map((o) => o.trim()).filter(Boolean).slice(0, 4) })),
      };
      r.status = "questions";
    });
    await emit({ kind: "questions_done", count: result.questions.length });
  } catch (err) {
    console.error(`run ${runId} questions failed:`, err);
    await updateRun(runId, (r) => {
      r.status = "error";
      r.error = err instanceof AgentError ? err.code : "unexpected";
    });
  }
}

/**
 * Interrupted work (the server stopped mid-step, e.g. at the 5-minute limit on Vercel) is picked
 * up once by itself from the last saved step: done steps are skipped. A second interruption within
 * 30 minutes stays an error, for the person to retry or report.
 */
export async function resumeInterrupted(before: Run, after: Run): Promise<{ run: Run; resume: boolean }> {
  if (before === after || after.error !== "interrupted") return { run: after, resume: false };
  const last = before.autoResumedAt ? Date.parse(before.autoResumedAt) : 0;
  if (Date.now() - last < 30 * 60 * 1000) return { run: after, resume: false };
  const run = await updateRun(before.id, (r) => {
    r.autoResumedAt = new Date().toISOString();
    r.status = before.status;
    r.error = null;
  });
  return { run, resume: true };
}

/** Marks runs that stopped mid-way (e.g. server restart) as failed so they can be retried. */
export function staleCheck(run: Run) {
  // On Vercel a function lives at most 5 minutes (maxDuration 300), so after 6 nothing is coming.
  const STALE_MS = (process.env.VERCEL ? 6 : 15) * 60 * 1000;
  if (isRunning(run.status) && Date.now() - new Date(run.updatedAt).getTime() > STALE_MS) {
    return updateRun(run.id, (r) => {
      r.status = "error";
      r.error = "interrupted";
    });
  }
  return run;
}
