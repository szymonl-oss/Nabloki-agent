// Private calendar feed URLs: one per person, stored as a hash, revocable by making a new one.
import { createHash, randomBytes } from "node:crypto";
import { kvDelete, kvGet, kvSet } from "../kv";

type Feed = { email: string; workspaceId: string; createdAt: string };
const hash = (token: string) => createHash("sha256").update(token).digest("hex");

export async function newFeedToken(email: string, workspaceId: string) {
  const previous = await kvGet<{ hash: string }>("calendarFeedByUser", email);
  if (previous) await kvDelete("calendarFeeds", previous.hash);
  const token = randomBytes(24).toString("base64url");
  await kvSet<Feed>("calendarFeeds", hash(token), { email, workspaceId, createdAt: new Date().toISOString() });
  await kvSet("calendarFeedByUser", email, { hash: hash(token) });
  return token;
}

export async function resolveFeed(token: string) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  return kvGet<Feed>("calendarFeeds", hash(token));
}

export const hasFeed = async (email: string) => Boolean(await kvGet("calendarFeedByUser", email));
