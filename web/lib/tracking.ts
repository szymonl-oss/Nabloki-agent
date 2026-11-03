// A link of its own for every creator, so the brand sees who brought sign-ups, bookings or
// installs even without a shop or a discount code. Clicks are counted by our redirect; the
// conversions come from the brand's site (a small webhook call) or a pasted list (CSV).
import { randomBytes } from "node:crypto";
import type { Run } from "./agent/schemas";
import { kvGet, kvSet } from "./kv";
import type { Deal } from "./outreach/schemas";
import { now, pushEvent, withDeal } from "./outreach/state";
import { siteUrl } from "./site";
import { getRun } from "./store";

type CodeRecord = { runId: string; dealId: string; workspaceId: string | null };

const newCode = () => randomBytes(5).toString("base64url").replace(/[-_]/g, "x").toLowerCase();

export const trackedUrl = (code: string) => `${siteUrl.replace(/\/$/, "")}/r/${code}`;

/** Gives a collaboration its own link (once). Returns the code. */
export async function ensureTracking(run: Run, deal: Deal) {
  if (deal.tracking?.code) return deal.tracking.code;
  const code = newCode();
  await kvSet<CodeRecord>("trackCodes", code, { runId: run.id, dealId: deal.id, workspaceId: run.workspaceId ?? null });
  let kept = code;
  await withDeal(run.id, deal.id, (d) => {
    if (d.tracking?.code) kept = d.tracking.code;
    else d.tracking = { code, clicks: 0, conversions: 0, value: 0, byType: {} };
  });
  return kept;
}

export const codeRecord = (code: string) => kvGet<CodeRecord>("trackCodes", code.toLowerCase());

/** Where a tracked link leads: the page the brand chose, else its site, with UTM tags for its analytics. */
export function landingFor(run: Run, deal: Deal) {
  const raw = run.outreach?.settings.landingUrl || run.input.url;
  let url: URL;
  try {
    url = new URL(raw);
    if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("bad");
  } catch {
    return null;
  }
  const campaign = run.campaigns.find((c) => c.id === deal.campaignId)?.name ?? "campaign";
  const slug = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^\w]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
  url.searchParams.set("utm_source", "nabloki");
  url.searchParams.set("utm_medium", "influencer");
  url.searchParams.set("utm_campaign", slug(campaign));
  url.searchParams.set("utm_content", slug(deal.creatorName));
  url.searchParams.set("nbk", deal.tracking?.code ?? "");
  return url.toString();
}

/** A click on a creator's link: counted, then sent on to the brand's page. */
export async function recordClick(code: string) {
  const rec = await codeRecord(code);
  if (!rec) return null;
  let target: string | null = null;
  await withDeal(rec.runId, rec.dealId, (d, _o, run) => {
    if (!d.tracking) return;
    d.tracking.clicks += 1;
    target = landingFor(run, d);
  });
  return target;
}

export const CONVERSION_TYPES = ["signup", "booking", "install", "purchase", "lead"] as const;
export type ConversionType = (typeof CONVERSION_TYPES)[number];

/**
 * One conversion (a sign-up, a booking…) credited to the creator whose link it came from.
 * `id` makes a repeated call harmless. Only a code from the same workspace counts.
 */
export async function recordConversion(input: { workspaceId: string; code: string; type: ConversionType; value?: number | null; id?: string | null }) {
  const rec = await codeRecord(input.code);
  if (!rec || rec.workspaceId !== input.workspaceId) return "unknown" as const;
  if (input.id) {
    const key = `${input.code.toLowerCase()}:${input.id.slice(0, 120)}`;
    if (await kvGet("convSeen", key)) return "duplicate" as const;
    await kvSet("convSeen", key, { at: now().toISOString() });
  }
  await withDeal(rec.runId, rec.dealId, (d, o) => {
    d.tracking ??= { code: input.code.toLowerCase(), clicks: 0, conversions: 0, value: 0, byType: {} };
    d.tracking.conversions += 1;
    d.tracking.value += Math.max(0, input.value ?? 0);
    d.tracking.byType[input.type] = (d.tracking.byType[input.type] ?? 0) + 1;
    if (d.tracking.conversions === 1) pushEvent(o, { kind: "results_collected", dealId: d.id, detail: `${d.creatorName}: ${input.type}` });
  });
  return "ok" as const;
}

/** Rows pasted from a spreadsheet: "code,type,value" (header optional, ; or , or tab). */
export function parseConversionsCsv(text: string) {
  const rows: { code: string; type: ConversionType; value: number | null; id: string | null }[] = [];
  for (const line of text.split(/\r?\n/)) {
    const cells = line.split(/[;,\t]/).map((c) => c.trim().replace(/^"|"$/g, ""));
    const code = (cells[0] ?? "").toLowerCase();
    if (!/^[a-z0-9]{5,12}$/.test(code)) continue;
    const type = (CONVERSION_TYPES as readonly string[]).includes((cells[1] ?? "").toLowerCase()) ? ((cells[1] as string).toLowerCase() as ConversionType) : "signup";
    const value = cells[2] ? Number(cells[2].replace(/\s/g, "").replace(",", ".")) : null;
    rows.push({ code, type, value: Number.isFinite(value) ? value : null, id: cells[3] || null });
  }
  return rows;
}

/** The key the brand's site uses to report conversions: "<workspaceId>.<secret>". */
export async function conversionKey(workspaceId: string, rotate = false) {
  const existing = await kvGet<{ secret: string }>("convKeys", workspaceId);
  if (existing && !rotate) return `${workspaceId}.${existing.secret}`;
  const secret = randomBytes(18).toString("base64url");
  await kvSet("convKeys", workspaceId, { secret, at: new Date().toISOString() });
  return `${workspaceId}.${secret}`;
}

/** The workspace a conversion key belongs to, or null. Constant-time comparison. */
export async function workspaceForKey(key: string) {
  const dot = key.indexOf(".");
  if (dot < 1) return null;
  const workspaceId = key.slice(0, dot);
  const rec = await kvGet<{ secret: string }>("convKeys", workspaceId);
  if (!rec) return null;
  const { timingSafeEqual } = await import("node:crypto");
  const a = Buffer.from(rec.secret);
  const b = Buffer.from(key.slice(dot + 1));
  return a.length === b.length && timingSafeEqual(a, b) ? workspaceId : null;
}

/** A run's tracked collaborations, for tests and reports. */
export async function trackingOf(runId: string) {
  const run = await getRun(runId);
  return (run?.outreach?.deals ?? []).filter((d) => d.tracking).map((d) => ({ dealId: d.id, ...d.tracking! }));
}
