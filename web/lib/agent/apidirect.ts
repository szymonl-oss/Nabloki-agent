// API Direct (apidirect.io): Instagram, TikTok and YouTube data with one key, paid per
// request by the platform (APIDIRECT_API_KEY). Every call is cached, counted against the
// agency's monthly allowance, and fails soft: callers fall back to what they did before.
import { kvGet, kvSet } from "../kv";
import { accessForWorkspace, billingEnabled } from "../billing";

export type SocialPlatform = "instagram" | "tiktok" | "youtube";
export const SOCIAL_PLATFORMS: SocialPlatform[] = ["instagram", "tiktok", "youtube"];

export class ApiDirectError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
  ) {
    super(`apidirect: ${code}`);
  }
}

export const apiDirectEnabled = () => Boolean(process.env.APIDIRECT_API_KEY);
const base = () => (process.env.APIDIRECT_API_BASE ?? "https://apidirect.io").replace(/\/$/, "");

// ---- Allowance per agency and month ----

/** Requests per month included in each plan. */
export const SOCIAL_LIMITS = { trial: 500, brand: 1_500, studio: 3_000, agency: 10_000, network: 30_000 } as const;

type Usage = { count: number; costUsd: number; notified?: boolean; workspaceId?: string | null; month?: string };
const month = () => new Date().toISOString().slice(0, 7);
const usageKey = (workspaceId: string | null | undefined) => `${workspaceId ?? "_"}:${month()}`;

export async function socialLimit(workspaceId: string | null | undefined): Promise<number | null> {
  if (billingEnabled() && workspaceId) {
    const access = await accessForWorkspace(workspaceId);
    if (access.plan !== "unlimited") return SOCIAL_LIMITS[access.plan];
  }
  const env = Number(process.env.APIDIRECT_MONTHLY_REQUESTS);
  return Number.isFinite(env) && env > 0 ? env : null;
}

export async function socialUsage(workspaceId: string | null | undefined) {
  const usage = (await kvGet<Usage>("apidirectUsage", usageKey(workspaceId))) ?? { count: 0, costUsd: 0 };
  return { used: usage.count, costUsd: Math.round(usage.costUsd * 1000) / 1000, limit: await socialLimit(workspaceId), enabled: apiDirectEnabled() };
}

async function reserve(workspaceId: string | null | undefined, units: number) {
  const limit = await socialLimit(workspaceId);
  const usage = (await kvGet<Usage>("apidirectUsage", usageKey(workspaceId))) ?? { count: 0, costUsd: 0 };
  if (limit !== null && usage.count + units > limit) {
    // Tell the agency once a month; everything keeps working the way it did before.
    if (!usage.notified && workspaceId) {
      await kvSet("apidirectUsage", usageKey(workspaceId), { ...usage, notified: true });
      const { notifyWorkspace } = await import("../notify");
      await notifyWorkspace(
        workspaceId,
        "pl",
        "Nabloki: wykorzystany miesięczny limit danych z social media",
        [`Zapytania w tym miesiącu: ${usage.count} z ${limit}. Do końca miesiąca agent wraca do szacunków i do statystyk od twórców.`],
        "/app/billing",
      ).catch(() => {});
    }
    throw new ApiDirectError("quota", 429);
  }
}

async function record(workspaceId: string | null | undefined, units: number, path: string) {
  const usage = (await kvGet<Usage>("apidirectUsage", usageKey(workspaceId))) ?? { count: 0, costUsd: 0 };
  const price = path.includes("/youtube/") ? 0.005 : 0.006;
  await kvSet("apidirectUsage", usageKey(workspaceId), { ...usage, workspaceId: workspaceId ?? null, month: month(), count: usage.count + units, costUsd: usage.costUsd + units * price });
}

// ---- Calls ----

// At most a few calls per endpoint at once (the service allows 10 per endpoint and key).
const g = globalThis as { __nablokiApiDirectSlots?: Map<string, { busy: number; queue: (() => void)[] }> };
const slots = (g.__nablokiApiDirectSlots ??= new Map());
const MAX_PARALLEL = 4;

async function withSlot<T>(path: string, fn: () => Promise<T>): Promise<T> {
  const s = slots.get(path) ?? { busy: 0, queue: [] };
  slots.set(path, s);
  if (s.busy >= MAX_PARALLEL) await new Promise<void>((r) => s.queue.push(r));
  s.busy++;
  try {
    return await fn();
  } finally {
    s.busy--;
    s.queue.shift()?.();
  }
}

/** Transient errors worth another try (per the service's error guide). */
const RETRY = new Set(["upstream_error", "upstream_connection_error", "upstream_timeout", "service_unavailable", "concurrency_limit_exceeded", "upstream_rate_limit"]);
const NOT_FOUND = new Set(["not_found", "channel_not_found"]);

const HOUR = 3_600_000;
export const TTL = { profile: 7 * 24 * HOUR, posts: 24 * HOUR, post: 6 * HOUR, comments: 6 * HOUR, search: 24 * HOUR };

type Cached<T> = { at: number; data: T | null };

const query = (params: Record<string, string | number>) => {
  const qs = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
  qs.sort();
  return qs;
};

/** GDPR erasure: drops what we cached about a profile (its data and its newest posts). */
export async function forgetProfile(url: string) {
  const { kvDelete } = await import("../kv");
  for (const [path, params] of [
    ["/v1/instagram/user", { url }],
    ["/v1/instagram/user/posts", { url, pages: 1 }],
    ["/v1/tiktok/user", { url }],
    ["/v1/tiktok/user/videos", { url, pages: 1 }],
    ["/v1/youtube/channel", { url }],
  ] as const) {
    await kvDelete("socialCache", `${path}?${query(params)}`);
  }
}
export type Scope = { workspaceId?: string | null };

/** GET a path; null when the account or post doesn't exist. Cached hits are free. */
export async function apiDirect<T>(path: string, params: Record<string, string | number>, opts: { ttl: number; units?: number } & Scope): Promise<T | null> {
  if (!apiDirectEnabled()) throw new ApiDirectError("disabled", 0);
  const qs = query(params);
  const key = `${path}?${qs}`;
  const cached = await kvGet<Cached<T>>("socialCache", key);
  if (cached && Date.now() - cached.at < opts.ttl) return cached.data;

  const units = opts.units ?? 1;
  await reserve(opts.workspaceId, units);
  const retryMs = Number(process.env.APIDIRECT_RETRY_MS ?? 1000);

  return withSlot(path, async () => {
    for (let attempt = 0; ; attempt++) {
      let status = 0;
      let code = "network_error";
      try {
        const res = await fetch(`${base()}${path}?${qs}`, { headers: { "X-API-Key": process.env.APIDIRECT_API_KEY! }, signal: AbortSignal.timeout(20_000) });
        status = res.status;
        const body = (await res.json().catch(() => null)) as (T & { code?: string }) | null;
        if (res.ok && body) {
          await record(opts.workspaceId, units, path);
          await kvSet<Cached<T>>("socialCache", key, { at: Date.now(), data: body });
          return body;
        }
        code = body?.code ?? `http_${res.status}`;
        if (res.status === 404 || NOT_FOUND.has(code)) {
          // Remember that it doesn't exist, so the same lookup isn't paid for again.
          await kvSet<Cached<T>>("socialCache", key, { at: Date.now(), data: null });
          return null;
        }
      } catch {
        code = "network_error";
      }
      if (attempt >= 3 || !(RETRY.has(code) || code === "network_error")) throw new ApiDirectError(code, status);
      await new Promise((r) => setTimeout(r, retryMs * 2 ** attempt));
    }
  });
}

// ---- Normalised data ----

export type SocialProfile = {
  platform: SocialPlatform;
  url: string;
  handle: string;
  name: string;
  followers: number | null;
  posts: number | null;
  verified: boolean;
  private: boolean;
  aiGenerated: boolean;
  country: string | null;
  /** Only an address the creator published on the profile. */
  email: string | null;
  bio: string;
  /** All-time views (YouTube channels only). */
  totalViews: number | null;
};

export type SocialPost = {
  url: string;
  author: string;
  date: string | null;
  views: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  caption: string;
  hashtags: string[];
  mentions: string[];
  /** Instagram's "Paid partnership" label; null where the platform doesn't say. */
  paidPartnership: boolean | null;
};

export function platformOf(url: string): SocialPlatform | null {
  try {
    const host = new URL(url).hostname.toLowerCase();
    if (host === "instagram.com" || host.endsWith(".instagram.com")) return "instagram";
    if (host === "tiktok.com" || host.endsWith(".tiktok.com")) return "tiktok";
    if (host === "youtube.com" || host.endsWith(".youtube.com") || host === "youtu.be") return "youtube";
  } catch {
    // not a URL
  }
  return null;
}

const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const s = (v: unknown) => (typeof v === "string" ? v : "");
/** "16.9M", "7.8K" → number (YouTube gives counts as text). */
export function countFrom(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const m = /^([\d.,]+)\s*([KMB])?$/i.exec(s(v).trim());
  if (!m) return null;
  const x = Number(m[1].replace(",", "."));
  return Number.isFinite(x) ? Math.round(x * ({ K: 1e3, M: 1e6, B: 1e9 }[(m[2] ?? "").toUpperCase() as "K"] ?? 1)) : null;
}
const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
export const emailIn = (text: string) => EMAIL.exec(text)?.[0].toLowerCase() ?? null;

type Raw = Record<string, unknown>;

export async function socialProfile(platform: SocialPlatform, url: string, scope: Scope = {}): Promise<SocialProfile | null> {
  if (platform === "instagram") {
    const r = await apiDirect<{ user: Raw }>("/v1/instagram/user", { url }, { ...scope, ttl: TTL.profile });
    if (!r?.user) return null;
    const u = r.user;
    return {
      platform,
      url: s(u.url) || url,
      handle: `@${s(u.username)}`,
      name: s(u.full_name),
      followers: n(u.follower_count),
      posts: n(u.media_count),
      verified: u.is_verified === true,
      private: u.is_private === true,
      aiGenerated: u.is_ai_generated_profile === true,
      country: s(u.account_based_in) || null,
      email: s(u.public_email).trim().toLowerCase() || emailIn(s(u.biography)),
      bio: s(u.biography),
      totalViews: null,
    };
  }
  if (platform === "tiktok") {
    const r = await apiDirect<{ user: Raw }>("/v1/tiktok/user", { url }, { ...scope, ttl: TTL.profile });
    if (!r?.user) return null;
    const u = r.user;
    return {
      platform,
      url: s(u.url) || url,
      handle: `@${s(u.username)}`,
      name: s(u.nickname),
      followers: n(u.followers),
      posts: n(u.video_count),
      verified: u.verified === true,
      private: u.is_private === true,
      aiGenerated: false,
      country: null,
      email: emailIn(s(u.bio)),
      bio: s(u.bio),
      totalViews: null,
    };
  }
  const r = await apiDirect<{ channel: Raw }>("/v1/youtube/channel", { url }, { ...scope, ttl: TTL.profile });
  if (!r?.channel) return null;
  const c = r.channel;
  return {
    platform,
    url: s(c.url) || url,
    handle: s(c.channel_name),
    name: s(c.channel_name),
    followers: countFrom(c.subscriber_count),
    posts: countFrom(c.video_count),
    verified: c.verified === true,
    private: false,
    aiGenerated: false,
    country: s(c.country) || null,
    // YouTube only says a business email exists, never the address.
    email: emailIn(s(c.description)),
    bio: s(c.description),
    totalViews: n(c.view_count),
  };
}

function toPost(p: Raw, platform: SocialPlatform): SocialPost {
  const tiktok = platform === "tiktok";
  return {
    url: s(p.url),
    author: s(p.author),
    date: s(p.date) || null,
    views: tiktok ? n(p.play_count) : n(p.views),
    likes: n(p.likes),
    comments: n(p.comments),
    shares: n(p.shares),
    caption: tiktok ? s(p.title) || s(p.snippet) : s(p.snippet) || s(p.title) || s(p.description),
    hashtags: Array.isArray(p.hashtags) ? (p.hashtags as unknown[]).map(String) : [],
    mentions: Array.isArray(p.mentions) ? (p.mentions as unknown[]).map(String) : [],
    paidPartnership: typeof p.is_paid_partnership === "boolean" ? p.is_paid_partnership : null,
  };
}

/** The newest posts (one page: 12 on Instagram, 30 on TikTok). YouTube channels: none here. */
export async function recentPosts(platform: SocialPlatform, url: string, scope: Scope = {}): Promise<SocialPost[]> {
  if (platform === "instagram") {
    const r = await apiDirect<{ posts: Raw[] }>("/v1/instagram/user/posts", { url, pages: 1 }, { ...scope, ttl: TTL.posts });
    return (r?.posts ?? []).map((p) => toPost(p, platform));
  }
  if (platform === "tiktok") {
    const r = await apiDirect<{ videos: Raw[] }>("/v1/tiktok/user/videos", { url, pages: 1 }, { ...scope, ttl: TTL.posts });
    return (r?.videos ?? []).map((p) => toPost(p, platform));
  }
  return [];
}

/** One published post or video (results after publication). */
export async function postDetails(url: string, scope: Scope = {}): Promise<SocialPost | null> {
  const platform = platformOf(url);
  if (platform === "instagram") {
    const r = await apiDirect<{ post: Raw }>("/v1/instagram/post", { url }, { ...scope, ttl: TTL.post });
    return r?.post ? toPost(r.post, platform) : null;
  }
  if (platform === "tiktok") {
    const r = await apiDirect<{ video: Raw }>("/v1/tiktok/video", { url }, { ...scope, ttl: TTL.post });
    return r?.video ? toPost(r.video, platform) : null;
  }
  if (platform === "youtube") {
    const r = await apiDirect<{ video: Raw }>("/v1/youtube/video", { url }, { ...scope, ttl: TTL.post });
    return r?.video ? toPost(r.video, platform) : null;
  }
  return null;
}

/** Comment texts under a post (Instagram 2 pages × 15, TikTok 50, YouTube 1 page). */
export async function postComments(url: string, scope: Scope = {}): Promise<string[]> {
  const platform = platformOf(url);
  const path = platform === "instagram" ? "/v1/instagram/post/comments" : platform === "tiktok" ? "/v1/tiktok/video/comments" : platform === "youtube" ? "/v1/youtube/comments" : null;
  if (!path) return [];
  const pages = platform === "instagram" ? 2 : 1;
  const r = await apiDirect<{ comments: Raw[] }>(path, { url, pages }, { ...scope, ttl: TTL.comments, units: pages });
  return (r?.comments ?? []).map((c) => s(c.text)).filter(Boolean);
}

export type FoundCreator = { platform: SocialPlatform; handle: string; name: string; url: string; followers: number | null; verified: boolean | null };

/** Accounts matching a keyword. */
export async function searchCreators(platform: SocialPlatform, query: string, scope: Scope = {}): Promise<FoundCreator[]> {
  if (platform === "instagram") {
    const r = await apiDirect<{ users: Raw[] }>("/v1/instagram/users", { query }, { ...scope, ttl: TTL.search });
    return (r?.users ?? []).map((u) => ({ platform, handle: `@${s(u.username)}`, name: s(u.full_name), url: s(u.url), followers: null, verified: u.is_verified === true }));
  }
  if (platform === "tiktok") {
    const r = await apiDirect<{ users: Raw[] }>("/v1/tiktok/users", { query }, { ...scope, ttl: TTL.search });
    return (r?.users ?? []).map((u) => ({ platform, handle: `@${s(u.username)}`, name: s(u.username), url: s(u.url), followers: n(u.followers), verified: u.verified === true }));
  }
  const r = await apiDirect<{ channels: Raw[] }>("/v1/youtube/channels", { query }, { ...scope, ttl: TTL.search });
  return (r?.channels ?? []).map((c) => ({ platform, handle: s(c.title), name: s(c.title), url: s(c.url), followers: countFrom(c.subscriber_count), verified: null }));
}

/** Posts or videos about a keyword: a way to find creators who actually post about it. */
export async function searchPosts(platform: "instagram" | "tiktok", query: string, scope: Scope & { region?: string } = {}): Promise<SocialPost[]> {
  if (platform === "instagram") {
    const r = await apiDirect<{ posts: Raw[] }>("/v1/instagram/posts", { query: query.replace(/^[#@]+/, "") }, { ...scope, ttl: TTL.search });
    return (r?.posts ?? []).map((p) => toPost(p, platform));
  }
  const params: Record<string, string> = { query };
  if (scope.region) params.region = scope.region.toLowerCase() === "uk" ? "gb" : scope.region.toLowerCase();
  const r = await apiDirect<{ videos: Raw[] }>("/v1/tiktok/videos", params, { ...scope, ttl: TTL.search });
  return (r?.videos ?? []).map((p) => toPost(p, platform));
}
