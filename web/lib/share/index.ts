// Links that let an agency's client review a campaign without an account. The token
// is only in the link; we store its hash, like session tokens in lib/auth.
import { createHash, randomBytes } from "node:crypto";
import { kvGet, kvList, kvSet } from "../kv";

export type ShareLink = {
  /** sha256 of the token, hex. Also the storage key. */
  id: string;
  runId: string;
  workspaceId: string;
  createdBy: string;
  createdAt: string;
  expiresAt: string;
  showPrices: boolean;
  showResults: boolean;
  revoked: boolean;
  lastViewedAt: string | null;
};

const COLLECTION = "shares";
const DAY = 24 * 60 * 60 * 1000;
export const SHARE_DAYS = 30;

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export async function createShare(input: {
  runId: string;
  workspaceId: string;
  createdBy: string;
  showPrices: boolean;
  showResults: boolean;
  days?: number;
}): Promise<{ share: ShareLink; token: string }> {
  const token = randomBytes(24).toString("base64url");
  const now = Date.now();
  const share: ShareLink = {
    id: hashToken(token),
    runId: input.runId,
    workspaceId: input.workspaceId,
    createdBy: input.createdBy,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + Math.min(Math.max(input.days ?? SHARE_DAYS, 1), 365) * DAY).toISOString(),
    showPrices: input.showPrices,
    showResults: input.showResults,
    revoked: false,
    lastViewedAt: null,
  };
  await kvSet(COLLECTION, share.id, share);
  return { share, token };
}

export const isActive = (s: ShareLink, now = Date.now()) => !s.revoked && Date.parse(s.expiresAt) > now;

/** The link behind a token, if it still works. */
export async function resolveShare(token: string): Promise<ShareLink | null> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const share = await kvGet<ShareLink>(COLLECTION, hashToken(token));
  return share && isActive(share) ? share : null;
}

export const getShare = (id: string) => kvGet<ShareLink>(COLLECTION, id);

export async function listShares(runId: string) {
  const all = await kvList<ShareLink>(COLLECTION);
  return all.filter((s) => s.runId === runId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function listSharesByWorkspace(workspaceId: string) {
  return (await kvList<ShareLink>(COLLECTION)).filter((s) => s.workspaceId === workspaceId);
}

export async function updateShare(id: string, patch: Partial<Pick<ShareLink, "revoked" | "showPrices" | "showResults" | "lastViewedAt">>) {
  const share = await getShare(id);
  if (!share) return null;
  const next = { ...share, ...patch };
  await kvSet(COLLECTION, id, next);
  return next;
}

export const shareUrl = (origin: string, locale: string, token: string) => `${origin.replace(/\/$/, "")}/${locale}/share/${token}`;
