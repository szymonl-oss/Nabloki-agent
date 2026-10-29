// Minimal YouTube Data API v3 client: the one platform where creator search and
// stats are available officially. Every function returns null/[] without a key.

const API = "https://www.googleapis.com/youtube/v3";

export type YouTubeChannel = {
  id: string;
  title: string;
  handle: string | null;
  url: string;
  subscribers: number | null;
  videoCount: number | null;
  viewCount: number | null;
  country: string | null;
  description: string;
};

export const youtubeEnabled = () => Boolean(process.env.YOUTUBE_API_KEY);

async function call<T>(endpoint: string, params: Record<string, string>): Promise<T | null> {
  const key = process.env.YOUTUBE_API_KEY;
  if (!key) return null;
  const qs = new URLSearchParams({ ...params, key });
  try {
    const res = await fetch(`${API}/${endpoint}?${qs}`, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

type ChannelItem = {
  id: string;
  snippet?: { title?: string; customUrl?: string; country?: string; description?: string };
  statistics?: {
    subscriberCount?: string;
    videoCount?: string;
    viewCount?: string;
    hiddenSubscriberCount?: boolean;
  };
};

const num = (v?: string) => (v === undefined ? null : Number(v));

function toChannel(item: ChannelItem): YouTubeChannel {
  const handle = item.snippet?.customUrl ?? null;
  return {
    id: item.id,
    title: item.snippet?.title ?? "",
    handle,
    url: handle ? `https://www.youtube.com/${handle.startsWith("@") ? handle : `@${handle}`}` : `https://www.youtube.com/channel/${item.id}`,
    subscribers: item.statistics?.hiddenSubscriberCount ? null : num(item.statistics?.subscriberCount),
    videoCount: num(item.statistics?.videoCount),
    viewCount: num(item.statistics?.viewCount),
    country: item.snippet?.country ?? null,
    description: (item.snippet?.description ?? "").slice(0, 300),
  };
}

export async function channelsByIds(ids: string[]): Promise<YouTubeChannel[]> {
  if (ids.length === 0) return [];
  const data = await call<{ items?: ChannelItem[] }>("channels", {
    part: "snippet,statistics",
    id: ids.slice(0, 50).join(","),
  });
  return (data?.items ?? []).map(toChannel);
}

export async function channelByHandle(handle: string): Promise<YouTubeChannel | null> {
  const data = await call<{ items?: ChannelItem[] }>("channels", {
    part: "snippet,statistics",
    forHandle: handle.startsWith("@") ? handle : `@${handle}`,
  });
  const item = data?.items?.[0];
  return item ? toChannel(item) : null;
}

export async function searchChannels(query: string, regionCode?: string, language?: string) {
  const params: Record<string, string> = { part: "snippet", type: "channel", q: query, maxResults: "10" };
  if (regionCode) params.regionCode = regionCode;
  if (language) params.relevanceLanguage = language;
  const data = await call<{ items?: { id?: { channelId?: string } }[] }>("search", params);
  const ids = (data?.items ?? []).map((i) => i.id?.channelId).filter((id): id is string => Boolean(id));
  return channelsByIds(ids);
}

/** Resolves a youtube.com profile URL (/@handle, /channel/ID, /c/name, /user/name) to channel data. */
export async function channelFromUrl(url: string): Promise<YouTubeChannel | null> {
  let pathname: string;
  try {
    pathname = new URL(url).pathname;
  } catch {
    return null;
  }
  const [first, second] = pathname.split("/").filter(Boolean);
  if (!first) return null;
  if (first.startsWith("@")) return channelByHandle(first);
  if (first === "channel" && second) return (await channelsByIds([second]))[0] ?? null;
  if ((first === "c" || first === "user") && second) return channelByHandle(second);
  return null;
}

/** Stats for a single video from a youtube.com/watch?v=, youtu.be/ or /shorts/ URL. */
export async function videoStatsFromUrl(url: string): Promise<{ views: number | null; likes: number | null; comments: number | null } | null> {
  let id: string | null = null;
  try {
    const u = new URL(url);
    if (u.hostname.endsWith("youtu.be")) id = u.pathname.slice(1);
    else if (u.pathname.startsWith("/shorts/")) id = u.pathname.split("/")[2];
    else id = u.searchParams.get("v");
  } catch {
    return null;
  }
  if (!id) return null;
  const data = await call<{ items?: { statistics?: { viewCount?: string; likeCount?: string; commentCount?: string } }[] }>("videos", {
    part: "statistics",
    id,
  });
  const st = data?.items?.[0]?.statistics;
  if (!st) return null;
  return { views: num(st.viewCount), likes: num(st.likeCount), comments: num(st.commentCount) };
}

/** Up to 50 top-level comments of a video (most relevant first). */
export async function videoComments(url: string): Promise<string[]> {
  let id: string | null = null;
  try {
    const u = new URL(url);
    if (u.hostname.endsWith("youtu.be")) id = u.pathname.slice(1);
    else if (u.pathname.startsWith("/shorts/")) id = u.pathname.split("/")[2];
    else id = u.searchParams.get("v");
  } catch {
    return [];
  }
  if (!id) return [];
  const data = await call<{ items?: { snippet?: { topLevelComment?: { snippet?: { textOriginal?: string } } } }[] }>("commentThreads", {
    part: "snippet",
    videoId: id,
    maxResults: "50",
    order: "relevance",
    textFormat: "plainText",
  });
  return (data?.items ?? []).map((i) => i.snippet?.topLevelComment?.snippet?.textOriginal ?? "").filter(Boolean);
}
