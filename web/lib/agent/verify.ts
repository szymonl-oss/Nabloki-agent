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

type LookupYouTube = (url: string) => Promise<YouTubeChannel | null>;

export type VerifiedCreator = Omit<CreatorDraft, "profiles"> & {
  profiles: VerifiedProfile[];
  metricsSource: "youtube_api" | "estimate" | "demo";
};

/**
 * Checks what the model returned instead of trusting it:
 * - drops profiles whose URL isn't on the platform's domain, and creators left with none
 * - drops creators already shown (same name or profile URL)
 * - when a YouTube key is set, replaces YouTube numbers with API data and drops
 *   YouTube profiles the API can't find (likely made up)
 */
export async function verifyCreators(
  drafts: CreatorDraft[],
  seenKeys: Set<string>,
  lookupYouTube: LookupYouTube = channelFromUrl,
  checkYouTube = youtubeEnabled(),
): Promise<VerifiedCreator[]> {
  const out: VerifiedCreator[] = [];

  for (const draft of drafts) {
    const profiles: VerifiedProfile[] = [];
    for (const p of draft.profiles) {
      const url = normalizeProfileUrl(p.platform, p.url);
      if (!url || profiles.some((q) => q.url === url)) continue;

      if (p.platform === "youtube" && checkYouTube) {
        const channel = await lookupYouTube(url);
        if (!channel) continue;
        profiles.push({
          platform: "youtube",
          url: channel.url,
          handle: channel.handle ?? p.handle,
          followers: channel.subscribers,
          avgViews:
            channel.viewCount !== null && channel.videoCount ? Math.round(channel.viewCount / channel.videoCount) : null,
          verified: true,
        });
        continue;
      }
      profiles.push({ ...p, url, verified: false });
    }
    if (profiles.length === 0) continue;

    const creator: VerifiedCreator = {
      ...draft,
      profiles,
      fitScore: Math.max(0, Math.min(100, Math.round(draft.fitScore))),
      evidence: draft.evidence.filter((e) => isHttpUrl(e.url)).slice(0, 5),
      metricsSource: profiles.some((p) => p.verified) ? "youtube_api" : "estimate",
    };

    const keys = creatorKeys(creator);
    if (keys.some((k) => seenKeys.has(k))) continue;
    keys.forEach((k) => seenKeys.add(k));
    out.push(creator);
  }

  return out.sort((a, b) => b.fitScore - a.fitScore);
}
