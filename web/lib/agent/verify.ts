import { apiDirectEnabled, recentPosts, socialProfile, SOCIAL_PLATFORMS, type SocialPlatform } from "./apidirect";
import { deadComments, followerJump, profileMetrics, redFlags, tierFromFollowers, type FollowerReading } from "./socialMetrics";
import { kvGet, kvSet } from "../kv";
import { channelFromUrl, youtubeEnabled, type YouTubeChannel } from "./youtube";
import type { CreatorDraft, Platform, VerifiedProfile } from "./schemas";

const PLATFORM_HOSTS: Record<Platform, string[]> = {
  youtube: ["youtube.com", "youtu.be"],
  tiktok: ["tiktok.com"],
  instagram: ["instagram.com"],
  facebook: ["facebook.com", "fb.com"],
  x: ["x.com", "twitter.com"],
};

function hostMatches(host: string, domain: string) {
  return host === domain || host.endsWith(`.${domain}`);
}

/** Returns a canonical profile URL if it belongs to the platform's domain, otherwise null. */
export function normalizeProfileUrl(platform: Platform, raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const host = url.hostname.toLowerCase();
  if (!PLATFORM_HOSTS[platform].some((d) => hostMatches(host, d))) return null;
  const pathname = url.pathname.replace(/\/+$/, "");
  if (!pathname) return null; // a bare domain is not a profile
  return `https://${host.replace(/^(m|mobile)\./, "www.")}${pathname}`;
}

export function isHttpUrl(raw: string) {
  try {
    const u = new URL(raw);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

/** Keys used to spot the same creator across campaigns and rounds. */
export function creatorKeys(c: { name: string; profiles: { url: string }[] }) {
  return [`name:${c.name.trim().toLowerCase()}`, ...c.profiles.map((p) => `url:${p.url.toLowerCase()}`)];
}

export type LookupResult =
  | { status: "found"; source: "youtube_api" | "social_api"; profile: Omit<VerifiedProfile, "platform" | "url">; flags: string[] }
  /** The platform says the account doesn't exist: likely made up. */
  | { status: "missing" }
  /** Couldn't check (no key, outage, allowance used up): keep it, unverified. */
  | { status: "unknown" };
export type Lookup = (platform: Platform, url: string) => Promise<LookupResult>;

type LookupOptions = { workspaceId?: string | null; market?: string | null; locale?: "pl" | "en"; competitors?: string[] };

/** Recent posts that name one of the brand's competitors: worth knowing before inviting the creator. */
export function competitorPosts(posts: { caption: string; mentions: string[]; date: string | null }[], competitors: string[], where: string, pl: boolean) {
  const names = competitors.map((c) => c.trim()).filter((c) => c.length >= 3);
  const out: string[] = [];
  for (const name of names) {
    const n = name.toLowerCase();
    // Handles drop spaces and punctuation: "CeraVe Polska" is @cerave_polska.
    const squash = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
    const post = posts.find((p) => p.caption.toLowerCase().includes(n) || p.mentions.some((m) => squash(m).includes(squash(name))));
    if (!post) continue;
    const when = post.date && !Number.isNaN(Date.parse(post.date)) ? ` (${new Date(post.date).toLocaleDateString(pl ? "pl-PL" : "en-GB")})` : "";
    out.push(pl ? `${where}: niedawny post z marką konkurencji ${name}${when}` : `${where}: recent post with competitor ${name}${when}`);
  }
  return out;
}

/** Official YouTube API when its key is set, API Direct for Instagram, TikTok (and YouTube without that key). */
export function defaultLookup(opts: LookupOptions = {}, lookupYouTube: (url: string) => Promise<YouTubeChannel | null> = channelFromUrl): Lookup {
  const scope = { workspaceId: opts.workspaceId };
  return async (platform, url) => {
    if (platform === "youtube" && youtubeEnabled()) {
      const channel = await lookupYouTube(url);
      if (!channel) return { status: "missing" };
      return {
        status: "found",
        source: "youtube_api",
        profile: {
          handle: channel.handle,
          followers: channel.subscribers,
          avgViews: channel.viewCount !== null && channel.videoCount ? Math.round(channel.viewCount / channel.videoCount) : null,
          verified: true,
          country: channel.country,
          checkedAt: new Date().toISOString(),
        },
        flags: [],
      };
    }
    if (!apiDirectEnabled() || !(SOCIAL_PLATFORMS as string[]).includes(platform)) return { status: "unknown" };
    try {
      const profile = await socialProfile(platform as SocialPlatform, url, scope);
      if (!profile) return { status: "missing" };
      const posts = await recentPosts(profile.platform, url, scope).catch(() => []);
      const m = profileMetrics(profile, posts);
      // Each check is remembered, so a sudden jump in followers shows next time.
      const histKey = url.trim().toLowerCase().replace(/^https?:\/\/(www\.)?/, "").replace(/\/+$/, "");
      const history = (await kvGet<FollowerReading[]>("followerHistory", histKey).catch(() => null)) ?? [];
      const where = profile.platform === "instagram" ? "Instagram" : profile.platform === "tiktok" ? "TikTok" : "YouTube";
      const pl = opts.locale !== "en";
      const growthFlags = m.followers ? followerJump(history, m.followers, where, pl) : [];
      if (m.followers) await kvSet("followerHistory", histKey, [...history, { at: new Date().toISOString(), followers: m.followers }].slice(-12)).catch(() => {});
      const ytAverage = profile.totalViews !== null && profile.posts ? Math.round(profile.totalViews / profile.posts) : null;
      return {
        status: "found",
        source: "social_api",
        profile: {
          handle: profile.handle || null,
          followers: m.followers,
          avgViews: m.avgViews ?? ytAverage,
          verified: true,
          engagementRate: m.engagementRate,
          lastPostAt: m.lastPostAt,
          country: profile.country,
          checkedAt: new Date().toISOString(),
        },
        flags: [...redFlags(m, profile, { market: opts.market, locale: opts.locale }), ...growthFlags, ...deadComments(posts, where, pl), ...competitorPosts(posts, opts.competitors ?? [], platform, opts.locale !== "en")],
      };
    } catch {
      return { status: "unknown" };
    }
  };
}

export type VerifiedCreator = Omit<CreatorDraft, "profiles"> & {
  profiles: VerifiedProfile[];
  metricsSource: "youtube_api" | "social_api" | "estimate" | "demo";
};

/**
 * Checks what the model returned instead of trusting it:
 * - drops profiles whose URL isn't on the platform's domain, and creators left with none
 * - drops creators already shown (same name or profile URL)
 * - where the platform data is available (YouTube API, API Direct), replaces the model's
 *   numbers with real ones, drops profiles that don't exist (likely made up), corrects the
 *   tier from the follower count and adds what looks off to the risks
 */
export async function verifyCreators(drafts: CreatorDraft[], seenKeys: Set<string>, opts: LookupOptions & { lookup?: Lookup } = {}): Promise<VerifiedCreator[]> {
  const lookup = opts.lookup ?? defaultLookup(opts);
  const out: VerifiedCreator[] = [];

  for (const draft of drafts) {
    // Cheap checks first, so we never pay to look up a creator we'd drop anyway.
    const candidates: { p: CreatorDraft["profiles"][number]; url: string }[] = [];
    for (const p of draft.profiles) {
      const url = normalizeProfileUrl(p.platform, p.url);
      if (url && !candidates.some((c) => c.url === url)) candidates.push({ p, url });
    }
    if (!candidates.length) continue;
    const keys = creatorKeys({ name: draft.name, profiles: candidates.map((c) => ({ url: c.url })) });
    if (keys.some((k) => seenKeys.has(k))) continue;

    const profiles: VerifiedProfile[] = [];
    const flags: string[] = [];
    let social = false;
    let official = false;
    for (const { p, url } of candidates) {
      const found = await lookup(p.platform, url);
      if (found.status === "missing") continue;
      if (found.status === "unknown") {
        profiles.push({ ...p, url, verified: false });
        continue;
      }
      profiles.push({ ...p, ...found.profile, handle: found.profile.handle ?? p.handle, platform: p.platform, url });
      flags.push(...found.flags);
      if (found.source === "social_api") social = true;
      else official = true;
    }
    if (profiles.length === 0) continue;

    // The tier follows the real audience, not the model's guess.
    const reach = Math.max(0, ...profiles.filter((p) => p.verified).map((p) => p.followers ?? 0));
    const creator: VerifiedCreator = {
      ...draft,
      tier: reach > 0 ? tierFromFollowers(reach) : draft.tier,
      risks: [...draft.risks, ...flags.filter((f) => !draft.risks.includes(f))],
      profiles,
      fitScore: Math.max(0, Math.min(100, Math.round(draft.fitScore))),
      evidence: draft.evidence.filter((e) => isHttpUrl(e.url)).slice(0, 5),
      metricsSource: social ? "social_api" : official ? "youtube_api" : "estimate",
    };

    const finalKeys = creatorKeys(creator);
    if (finalKeys.some((k) => seenKeys.has(k))) continue;
    finalKeys.forEach((k) => seenKeys.add(k));
    out.push(creator);
  }

  return out.sort((a, b) => b.fitScore - a.fitScore);
}
