// Decisions on the phone: Web Push notifications with "Approve" / "Don't send" buttons that
// work from the lock screen. Each button carries a signed token for one decision, one option
// and one person, valid for two days; it only acts while that exact decision still waits.
import { CONTACT_EMAIL } from "./contact";
import { createHash } from "node:crypto";
import webpush from "web-push";
import { getUser, type User } from "./auth";
import { sign, verifySigned } from "./crypto";
import { decisionsFor, type Decision } from "./decisions";
import { SLACK_KINDS } from "./integrations/slack";
import { kvDelete, kvList, kvSet } from "./kv";
import { ActionError, applyAction } from "./outreach/actions";
import { clientApprovalRequired } from "./production/clientReview";
import { siteUrl } from "./site";
import { getRun } from "./store";

export type PushSubscriptionJson = { endpoint: string; expirationTime?: number | null; keys: { p256dh: string; auth: string } };
type Stored = { id: string; userEmail: string; workspaceId: string; subscription: PushSubscriptionJson; at: string };

export const pushEnabled = () => Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
export const pushPublicKey = () => process.env.VAPID_PUBLIC_KEY || null;
const idOf = (endpoint: string) => createHash("sha256").update(endpoint).digest("base64url").slice(0, 24);

export async function savePushSubscription(user: User, subscription: PushSubscriptionJson) {
  if (!user.workspaceId) throw new Error("no_workspace");
  const id = idOf(subscription.endpoint);
  await kvSet<Stored>("pushSubs", id, { id, userEmail: user.email, workspaceId: user.workspaceId, subscription, at: new Date().toISOString() });
  return id;
}
export const removePushSubscription = (endpoint: string) => kvDelete("pushSubs", idOf(endpoint));
export const pushSubscriptionsFor = async (workspaceId: string) => (await kvList<Stored>("pushSubs")).filter((s) => s.workspaceId === workspaceId);

type Sender = (sub: PushSubscriptionJson, payload: string) => Promise<{ statusCode: number }>;
let sender: Sender | null = null;
export const setPushSenderForTests = (s: Sender | null) => {
  sender = s;
};

function send(sub: PushSubscriptionJson, payload: string) {
  if (sender) return sender(sub, payload);
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || `mailto:${CONTACT_EMAIL}`, process.env.VAPID_PUBLIC_KEY!, process.env.VAPID_PRIVATE_KEY!);
  return webpush.sendNotification(sub, payload, { TTL: 48 * 3600, urgency: "high" });
}

const TTL_MS = 48 * 3600_000;
export const decisionToken = (email: string, runId: string, key: string, option: string, now = Date.now()) =>
  sign(Buffer.from(JSON.stringify({ e: email, r: runId, k: key, o: option, x: now + TTL_MS })).toString("base64url"));

/** Up to two buttons: the recommended option and the "no" one, for decisions simple enough for a phone. */
function buttons(d: Decision) {
  if (!SLACK_KINDS.includes(d.kind)) return [];
  const primary = d.options.find((o) => o.tone === "primary") ?? null;
  const no = d.options.find((o) => o.tone === "danger" || o.id === "cancel" || o.id === "reject") ?? null;
  return [primary, no].filter((o): o is NonNullable<typeof o> => Boolean(o)).slice(0, 2);
}

/** Sends each waiting decision to the phones of the company's people. Dead subscriptions are dropped. */
export async function pushDecisions(workspaceId: string | undefined, locale: "pl" | "en", decisions: Decision[]) {
  if (!workspaceId || !decisions.length || (!pushEnabled() && !sender)) return 0;
  const subs = await pushSubscriptionsFor(workspaceId);
  let sent = 0;
  for (const sub of subs) {
    for (const d of decisions.slice(0, 5)) {
      const url = `${siteUrl}/${locale}${d.href}`;
      const payload = JSON.stringify({
        title: d.title,
        body: d.summary,
        url,
        tag: d.key,
        actions: buttons(d).map((o) => ({ action: o.id, title: o.label, token: decisionToken(sub.userEmail, d.runId, d.key, o.id) })),
      });
      try {
        await send(sub.subscription, payload);
        sent++;
      } catch (err) {
        const code = (err as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) {
          await removePushSubscription(sub.subscription.endpoint);
          break;
        }
        console.error("[nabloki] push failed", code ?? err);
      }
    }
  }
  return sent;
}

/** A button pressed on the phone: checks the token, the person and that the decision still waits. */
export async function actOnPushToken(token: string, now = Date.now()): Promise<{ result: "decided" | "stale" | "refused"; label?: string }> {
  const raw = verifySigned(token);
  if (!raw) return { result: "refused" };
  let t: { e: string; r: string; k: string; o: string; x: number };
  try {
    t = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
  } catch {
    return { result: "refused" };
  }
  if (!t.x || t.x < now) return { result: "stale" };
  const [user, run] = await Promise.all([getUser(t.e), getRun(t.r)]);
  if (!user || !run || !run.workspaceId || user.workspaceId !== run.workspaceId) return { result: "refused" };
  const decision = decisionsFor(run, { locale: run.locale, clientApproval: await clientApprovalRequired(run) }).find((d) => d.key === t.k);
  const option = decision && SLACK_KINDS.includes(decision.kind) ? decision.options.find((o) => o.id === t.o) : undefined;
  if (!option) return { result: "stale" };
  try {
    for (const a of option.actions) await applyAction(run.id, a, user.email, { clientApproval: a.action === "approve_content" ? await clientApprovalRequired(run) : undefined });
  } catch (err) {
    if (err instanceof ActionError) return { result: "stale" };
    throw err;
  }
  return { result: "decided", label: option.label };
}
