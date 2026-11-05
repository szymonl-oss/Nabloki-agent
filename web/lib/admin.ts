// The product owner's panel: the whole business on one page. Money (revenue from plans
// against what the AI costs), every company with its pilot numbers, how well the agent
// works, the health of the system and signs of abuse. Read-only; changes go through the
// existing admin actions (suspend, AI limit).
import { socialUsage } from "./agent/apidirect";
import type { Run } from "./agent/schemas";
import { jevMode, jevStats, TRUST_MIN, TRUST_SHARE } from "./agent/jev";
import { configuredProviders, kieGaps } from "./agent/providers";
import { listSignups } from "./waitlist";
import { budgetState, usageFor } from "./agent/usage";
import { listUsers } from "./auth";
import { kvList } from "./kv";
import { convert } from "./markets";
import { listProblems, pilotNumbers, readiness } from "./pilot";
import { brandPricing, pricing } from "./pricing";
import { listRunsByWorkspace } from "./store";
import { workspaceKind, type Workspace } from "./workspace";

const DAY = 86_400_000;
const AGENCY_PLAN_INDEX: Record<string, number> = { studio: 0, agency: 1, network: 2 };

/** What a company pays a month by its plan (list price, in USD for comparing with the AI cost). */
export function monthlyRevenueUsd(ws: Pick<Workspace, "billing">) {
  const b = ws.billing;
  if (!b || b.status !== "active") return 0;
  const price = b.plan === "brand" ? brandPricing.en.monthly : b.plan in AGENCY_PLAN_INDEX ? pricing.en.monthly[AGENCY_PLAN_INDEX[b.plan]] : 0;
  return convert(price, pricing.en.currency, "USD") ?? price;
}

/** How the agent's work went, from the stored campaigns. */
export function quality(runs: Run[]) {
  const deals = runs.flatMap((r) => r.outreach?.deals ?? []);
  const events = runs.flatMap((r) => r.outreach?.events ?? []);
  const sent = deals.flatMap((d) => d.messages).filter((m) => m.direction === "out" && m.status === "sent");
  const edited = sent.filter((m) => m.edited).length;
  const count = (kind: string) => events.filter((e) => e.kind === kind).length;
  return {
    sent: sent.length,
    editedShare: sent.length ? edited / sent.length : 0,
    held: count("held"),
    sendFailed: count("send_failed"),
    optedOut: count("opted_out"),
    contacted: deals.filter((d) => d.messages.some((m) => m.direction === "out" && m.status === "sent")).length,
  };
}

export async function ownerOverview(now = Date.now()) {
  const [workspaces, users, problems, errors] = await Promise.all([kvList<Workspace>("workspaces"), listUsers(), listProblems(), kvList<{ at: string; where: string; message: string }>("errorLog")]);
  const rows = await Promise.all(
    workspaces.map(async (ws) => {
      const runs = await listRunsByWorkspace(ws.id);
      const owner = users.find((u) => u.workspaceId === ws.id && u.workspaceRole === "owner");
      const ai = await budgetState(ws);
      const usage = await usageFor(ws.id);
      // Creator data (API Direct) is a cost too: it counts against the margin.
      const data = (await socialUsage(ws.id)).costUsd;
      const revenue = monthlyRevenueUsd(ws);
      const q = quality(runs);
      const lastTick = runs.map((r) => r.outreach?.lastTickAt).filter((x): x is string => Boolean(x)).sort().at(-1) ?? null;
      const sentToday = runs.reduce((n, r) => n + (r.outreach?.sentLog ?? []).filter((at) => now - Date.parse(at) < DAY).length, 0);
      return {
        id: ws.id,
        name: ws.name,
        kind: workspaceKind(ws),
        createdAt: ws.createdAt,
        owner: owner?.email ?? null,
        members: users.filter((u) => u.workspaceId === ws.id).length,
        verified: !ws.unverified,
        suspendedAt: ws.suspendedAt ?? null,
        plan: ws.billing?.plan ?? null,
        status: ws.billing?.status ?? null,
        campaigns: runs.length,
        pilot: pilotNumbers(runs, now),
        quality: q,
        ai: { used: usage.costUsd, limit: ai.limit, warn: ai.warn, over: ai.over, byTask: usage.byTask, ownLimit: ws.aiBudgetUsd ?? null },
        revenueUsd: revenue,
        dataCostUsd: data,
        marginShare: revenue > 0 ? (revenue - usage.costUsd - data) / revenue : null,
        problems: problems.filter((p) => p.workspaceId === ws.id).length,
        lastTickAt: lastTick,
        sentToday,
      };
    }),
  );
  rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const revenue = rows.reduce((n, r) => n + r.revenueUsd, 0);
  const aiCost = rows.reduce((n, r) => n + r.ai.used, 0) + (await usageFor(null)).costUsd;
  const dataCost = rows.reduce((n, r) => n + r.dataCostUsd, 0);
  const byTask: Record<string, number> = {};
  for (const r of rows) for (const [k, v] of Object.entries(r.ai.byTask)) byTask[k] = (byTask[k] ?? 0) + (v ?? 0);
  const sum = (f: (r: (typeof rows)[number]) => number) => rows.reduce((n, r) => n + f(r), 0);
  const recentErrors = errors.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 20);

  return {
    totals: {
      companies: rows.length,
      active: rows.filter((r) => r.lastTickAt && now - Date.parse(r.lastTickAt) < 7 * DAY).length,
      newThisWeek: rows.filter((r) => now - Date.parse(r.createdAt) < 7 * DAY).length,
      paying: rows.filter((r) => r.status === "active").length,
      contacted: sum((r) => r.pilot.creatorsContacted),
      replied: sum((r) => r.pilot.replied),
      agreed: sum((r) => r.pilot.agreed),
      published: sum((r) => r.pilot.published),
    },
    money: { revenueUsd: revenue, aiCostUsd: aiCost, dataCostUsd: dataCost, marginShare: revenue > 0 ? (revenue - aiCost - dataCost) / revenue : null, byTask },
    quality: {
      sent: sum((r) => r.quality.sent),
      editedShare: sum((r) => r.quality.sent) ? sum((r) => r.quality.editedShare * r.quality.sent) / sum((r) => r.quality.sent) : 0,
      held: sum((r) => r.quality.held),
      sendFailed: sum((r) => r.quality.sendFailed),
      optedOut: sum((r) => r.quality.optedOut),
      problems: problems.slice(0, 30),
    },
    health: {
      readiness: readiness(),
      errors: recentErrors,
      errorsToday: errors.filter((e) => now - Date.parse(e.at) < DAY).length,
      // The second model (Jev): how often it agreed with Claude, per kind of reply.
      jev: { mode: jevMode(), stats: await jevStats(), trustShare: TRUST_SHARE, trustMin: TRUST_MIN },
      // Which AI providers are set, and what kie.ai handed over to Anthropic in the last day.
      ai: { providers: configuredProviders(), kieGaps: await kieGaps() },
    },
    // Sales-call requests from the landing page, newest first.
    calls: await listSignups(30).catch(() => []),
    abuse: {
      unverified: rows.filter((r) => !r.verified).map((r) => ({ id: r.id, name: r.name, owner: r.owner, createdAt: r.createdAt })),
      // Many emails in a day from an account on a trial, or many creators asking not to be written to.
      heavySenders: rows.filter((r) => r.sentToday >= 50 && r.status !== "active").map((r) => ({ id: r.id, name: r.name, sentToday: r.sentToday })),
      optOuts: rows.filter((r) => r.quality.contacted >= 10 && r.quality.optedOut / r.quality.contacted > 0.1).map((r) => ({ id: r.id, name: r.name, share: r.quality.optedOut / r.quality.contacted })),
    },
    workspaces: rows,
  };
}
