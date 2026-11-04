// What a creator's real numbers say, computed in code from their profile and newest
// posts: typical views, engagement, how active they are, and what looks off.
import type { SocialPost, SocialProfile } from "./apidirect";
import { CREATOR_TIERS } from "./schemas";

type Tier = (typeof CREATOR_TIERS)[number];

export function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** "2026-07-02 18:58:11" (UTC) or ISO → ms. */
export const postTime = (date: string | null) => {
  if (!date) return null;
  const t = Date.parse(/^\d{4}-\d{2}-\d{2} \d/.test(date) ? `${date.replace(" ", "T")}Z` : date);
  return Number.isFinite(t) ? t : null;
};

export type ProfileMetrics = {
  followers: number | null;
  /** Median views of the newest videos/reels (null when none have views). */
  avgViews: number | null;
  /** Median (likes + comments) ÷ followers, as a fraction (0.034 = 3.4%). */
  engagementRate: number | null;
  postsLast30d: number;
  lastPostAt: string | null;
};

const DAY = 86_400_000;

export function profileMetrics(profile: SocialProfile, posts: SocialPost[], now = Date.now()): ProfileMetrics {
  const views = median(posts.flatMap((p) => (p.views !== null ? [p.views] : [])));
  const followers = profile.followers;
  const er = followers ? median(posts.flatMap((p) => (p.likes !== null ? [(p.likes + (p.comments ?? 0)) / followers] : []))) : null;
  const times = posts.flatMap((p) => {
    const t = postTime(p.date);
    return t === null ? [] : [t];
  });
  const last = times.length ? Math.max(...times) : null;
  return {
    followers,
    avgViews: views === null ? null : Math.round(views),
    engagementRate: er === null ? null : Math.round(er * 10_000) / 10_000,
    postsLast30d: times.filter((t) => t > now - 30 * DAY).length,
    lastPostAt: last === null ? null : new Date(last).toISOString(),
  };
}

export function tierFromFollowers(followers: number): Tier {
  if (followers < 10_000) return "nano";
  if (followers < 100_000) return "micro";
  if (followers < 500_000) return "mid";
  return "macro";
}

// Country names as API Direct gives them for Instagram ("United States"), for the market check.
const COUNTRY_NAMES: Record<string, string[]> = {
  PL: ["poland", "polska"],
  DE: ["germany", "deutschland"],
  CZ: ["czech republic", "czechia"],
  GB: ["united kingdom"],
  US: ["united states"],
  FR: ["france"],
  ES: ["spain"],
  IT: ["italy"],
  UA: ["ukraine"],
};

/** What a person should know before contacting this creator. Nothing here drops them. */
export function redFlags(m: ProfileMetrics, profile: SocialProfile, opts: { market?: string | null; locale?: "pl" | "en"; now?: number } = {}): string[] {
  const pl = (opts.locale ?? "pl") === "pl";
  const now = opts.now ?? Date.now();
  const where = profile.platform === "instagram" ? "Instagram" : profile.platform === "tiktok" ? "TikTok" : "YouTube";
  const flags: string[] = [];
  if (profile.private) flags.push(pl ? `${where}: konto prywatne` : `${where}: private account`);
  if (profile.aiGenerated) flags.push(pl ? `${where}: profil oznaczony jako generowany przez AI` : `${where}: profile marked as AI-generated`);
  if (m.lastPostAt && Date.parse(m.lastPostAt) < now - 60 * DAY) flags.push(pl ? `${where}: brak nowych postów od ponad 60 dni` : `${where}: no new posts for over 60 days`);
  if (m.engagementRate !== null && (m.followers ?? 0) > 10_000 && m.engagementRate < 0.005) {
    const pct = (m.engagementRate * 100).toLocaleString(pl ? "pl-PL" : "en-GB", { maximumFractionDigits: 2 });
    flags.push(pl ? `${where}: bardzo niskie zaangażowanie (${pct}%), możliwe kupione obserwacje` : `${where}: very low engagement (${pct}%), possibly bought followers`);
  }
  const market = opts.market?.toUpperCase();
  if (market && profile.country) {
    const names = COUNTRY_NAMES[market];
    const c = profile.country.trim().toLowerCase();
    if (names && !names.includes(c) && c !== market.toLowerCase()) flags.push(pl ? `${where}: konto prowadzone z innego kraju (${profile.country})` : `${where}: account based in another country (${profile.country})`);
  }
  return flags;
}

/** Lots of likes and almost no comments, post after post: often bought likes or engagement pods. */
export function deadComments(posts: SocialPost[], where: string, pl: boolean): string[] {
  const rated = posts.filter((p) => (p.likes ?? 0) >= 500 && p.comments !== null);
  if (rated.length < 4) return [];
  const ratio = median(rated.map((p) => (p.comments ?? 0) / (p.likes ?? 1)));
  if (ratio === null || ratio >= 0.002) return [];
  return [pl ? `${where}: dużo polubień, prawie brak komentarzy (możliwe kupione polubienia)` : `${where}: many likes, almost no comments (possibly bought likes)`];
}

export type FollowerReading = { at: string; followers: number };

/** A sudden jump against an earlier check (7 to 90 days back): +40% and at least 5,000 new followers. */
export function followerJump(history: FollowerReading[], current: number, where: string, pl: boolean, now = Date.now()): string[] {
  const before = history.filter((h) => now - Date.parse(h.at) >= 7 * DAY && now - Date.parse(h.at) <= 90 * DAY).sort((a, b) => a.at.localeCompare(b.at))[0];
  if (!before || before.followers <= 0) return [];
  const growth = (current - before.followers) / before.followers;
  if (growth < 0.4 || current - before.followers < 5000) return [];
  const days = Math.round((now - Date.parse(before.at)) / DAY);
  const pct = Math.round(growth * 100);
  return [pl ? `${where}: nagły skok obserwujących (+${pct}% w ${days} dni), sprawdź, czy nie są kupione` : `${where}: sudden follower jump (+${pct}% in ${days} days), check they aren't bought`];
}
