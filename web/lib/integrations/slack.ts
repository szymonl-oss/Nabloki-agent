// "Add to Slack": the agency installs the platform's Slack app once. Notifications then
// carry buttons, so a teammate approves or stops a message without opening the app.
// Every click is checked: Slack's signature, the agency's own Slack workspace, and the
// clicking person's email must belong to a member of the agency.
import { createHmac, timingSafeEqual } from "node:crypto";
import type { Run } from "../agent/schemas";
import { getUser } from "../auth";
import { ActionError, applyAction } from "../outreach/actions";
import { getRun } from "../store";
import { getWorkspace } from "../workspace";
import type { Attention } from "../notify";
import { decisionsFor, type Decision } from "../decisions";
import { clientApprovalRequired } from "../production/clientReview";
import type { SlackApp } from "./index";
import { notifyTargets } from "./accounts";

const SCOPES = "incoming-webhook,chat:write,users:read,users:read.email";
const api = () => (process.env.SLACK_API_BASE || "https://slack.com/api").replace(/\/$/, "");

export const slackAvailable = () => Boolean(process.env.SLACK_CLIENT_ID && process.env.SLACK_CLIENT_SECRET && process.env.SLACK_SIGNING_SECRET);

export const slackRedirectUri = (origin: string) => `${(process.env.NEXT_PUBLIC_SITE_URL || origin).replace(/\/$/, "")}/api/integrations/slack/callback`;

export function slackAuthorizeUrl(origin: string, state: string) {
  const params = new URLSearchParams({ client_id: process.env.SLACK_CLIENT_ID!, scope: SCOPES, redirect_uri: slackRedirectUri(origin), state });
  return `https://slack.com/oauth/v2/authorize?${params}`;
}

type SlackResponse = { ok: boolean; error?: string } & Record<string, unknown>;

async function call(method: string, body: Record<string, string>, token?: string): Promise<SlackResponse> {
  const res = await fetch(`${api()}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: new URLSearchParams(body),
    signal: AbortSignal.timeout(10_000),
  });
  const data = (await res.json().catch(() => ({ ok: false, error: `http_${res.status}` }))) as SlackResponse;
  if (!data.ok) throw new Error(`slack ${method}: ${data.error ?? "failed"}`);
  return data;
}

/** The code from the OAuth callback → bot token and the channel the agency picked. */
export async function exchangeSlackCode(code: string, origin: string): Promise<SlackApp & { webhook: string }> {
  const data = (await call("oauth.v2.access", {
    client_id: process.env.SLACK_CLIENT_ID!,
    client_secret: process.env.SLACK_CLIENT_SECRET!,
    code,
    redirect_uri: slackRedirectUri(origin),
  })) as SlackResponse & { access_token: string; team: { id: string; name: string }; incoming_webhook?: { url: string; channel: string; channel_id: string } };
  if (!data.incoming_webhook?.url) throw new Error("slack: no channel chosen");
  return {
    botToken: data.access_token,
    teamId: data.team.id,
    teamName: data.team.name,
    channel: data.incoming_webhook.channel,
    channelId: data.incoming_webhook.channel_id,
    webhook: data.incoming_webhook.url,
  };
}

/** Slack signs every request with the app's signing secret: v0=HMAC(v0:timestamp:body). */
export function verifySlackRequest(body: string, timestamp: string | null, signature: string | null, secret = process.env.SLACK_SIGNING_SECRET, now = Date.now()) {
  if (!secret || !timestamp || !signature || !/^\d+$/.test(timestamp)) return false;
  if (Math.abs(now / 1000 - Number(timestamp)) > 300) return false;
  const expected = Buffer.from(`v0=${createHmac("sha256", secret).update(`v0:${timestamp}:${body}`).digest("hex")}`);
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

// ---- Messages ----

type Block = Record<string, unknown>;
const mrkdwn = (text: string) => ({ type: "mrkdwn", text });
const plain = (text: string) => ({ type: "plain_text", text: text.slice(0, 75), emoji: true });
// Slack's mrkdwn treats these as control characters.
const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Decisions that can be taken from Slack: what they do is short enough to read there. */
/** Decisions simple enough to take outside the app (Slack, phone notifications). */
export const SLACK_KINDS: Decision["kind"][] = ["message", "agreement", "content"];

/** A decision as Slack blocks: the text, the agent's recommendation and what each button does. */
function decisionBlocks(run: Pick<Run, "id" | "locale">, d: Decision, open: Block): Block[] {
  const pl = run.locale === "pl";
  const preview = d.body ? (d.body.length > 600 ? `${d.body.slice(0, 600)}…` : d.body) : "";
  const lines = [
    `*${escape(d.summary)}*`,
    ...d.flags.map((f) => `:warning: ${escape(f)}`),
    ...(d.recommendation ? [`_${pl ? "Agent poleca" : "The agent recommends"}:_ ${escape(d.recommendation.text)}`] : []),
    ...d.facts.slice(0, 4).map((f) => `${f.warn ? ":warning: " : ""}${escape(f.label)}: *${escape(f.value)}*`),
    ...(preview ? [`>${escape(preview).replace(/\n/g, "\n>")}`] : []),
    `*${pl ? "Co się stanie" : "What happens"}:*`,
    ...d.options.map((o) => `• *${escape(o.label)}*: ${escape(o.effects.join(" "))}`),
  ];
  const recommended = d.recommendation?.option ?? d.options.find((o) => o.tone === "primary")?.id;
  return [
    { type: "divider" },
    { type: "section", text: mrkdwn(lines.join("\n").slice(0, 2900)) },
    {
      type: "actions",
      block_id: `dec:${d.key}`.slice(0, 255),
      elements: [
        ...d.options.slice(0, 3).map((o) => ({
          type: "button",
          ...(o.id === recommended ? { style: "primary" } : o.tone === "danger" ? { style: "danger" } : {}),
          text: plain(o.label),
          action_id: `nabloki_decide_${o.id}`,
          value: JSON.stringify({ r: d.runId, k: d.key, o: o.id }),
          ...(o.tone === "danger"
            ? { confirm: { title: plain(o.label), text: mrkdwn(escape(o.effects.join(" ")).slice(0, 300)), confirm: plain(o.label), deny: plain(pl ? "Wróć" : "Back") } }
            : {}),
        })),
        open,
      ],
    },
  ];
}

/** One section per item; decisions get their full explanation and buttons, the rest a link. */
export function slackBlocks(run: Pick<Run, "id" | "locale">, title: string, items: Attention[], appUrl: (path: string) => string): Block[] {
  const pl = run.locale === "pl";
  const blocks: Block[] = [{ type: "section", text: mrkdwn(`*${escape(title)}*`) }];
  // Slack allows 50 blocks per message; the rest is one link away.
  const shown = items.slice(0, 12);
  for (const item of shown) {
    // A morning digest spans campaigns: each decision knows its own campaign.
    const open = { type: "button", text: plain(pl ? "Otwórz" : "Open"), url: appUrl(item.decision ? `/app/inbox?d=${encodeURIComponent(item.decision.key)}` : (item.dealId ? `/app/${run.id}?tab=deals&deal=${item.dealId}` : `/app/${run.id}`)), action_id: "nabloki_open" };
    if (item.decision && SLACK_KINDS.includes(item.decision.kind) && item.decision.options.length) {
      blocks.push(...decisionBlocks(run, item.decision, open));
    } else if (item.approve) {
      const value = JSON.stringify({ r: run.id, m: item.approve.messageId });
      blocks.push(
        { type: "divider" },
        { type: "section", text: mrkdwn(`*${escape(item.text)}*${(item.approve.heldFor ?? []).map((r) => `\n:warning: ${escape(r)}`).join("")}\n>${escape(item.approve.preview).replace(/\n/g, "\n>")}`) },
        {
          type: "actions",
          block_id: `msg:${item.approve.messageId}`,
          elements: [
            { type: "button", style: "primary", text: plain(pl ? "Zatwierdź i wyślij" : "Approve and send"), action_id: "nabloki_approve", value },
            {
              type: "button",
              style: "danger",
              text: plain(pl ? "Nie wysyłaj" : "Don't send"),
              action_id: "nabloki_cancel",
              value,
              confirm: {
                title: plain(pl ? "Nie wysyłać tej wiadomości?" : "Don't send this message?"),
                text: mrkdwn(pl ? "Wiadomość zostanie anulowana. Przy pierwszym mailu oznacza to rezygnację z kontaktu z tą osobą." : "The message will be cancelled. For a first email this means not contacting this person."),
                confirm: plain(pl ? "Nie wysyłaj" : "Don't send"),
                deny: plain(pl ? "Wróć" : "Back"),
              },
            },
            open,
          ],
        },
      );
    } else {
      blocks.push({ type: "section", text: mrkdwn(`• ${escape(item.text)}`), accessory: open });
    }
  }
  if (items.length > shown.length) blocks.push({ type: "context", elements: [mrkdwn(pl ? `…i jeszcze ${items.length - shown.length} w aplikacji` : `…and ${items.length - shown.length} more in the app`)] });
  return blocks;
}

// ---- Clicks ----

export type SlackInteraction = {
  type: string;
  team?: { id: string };
  user?: { id: string; team_id?: string };
  response_url?: string;
  actions?: { action_id: string; value?: string; block_id?: string }[];
  message?: { blocks?: Block[]; text?: string };
};

async function respond(url: string | undefined, body: Record<string, unknown>) {
  if (!url) return;
  await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(10_000) }).catch((err) => console.error("slack response_url failed", err));
}

/** Handles a button click. Returns what happened (also posted back to Slack). */
export async function handleSlackInteraction(payload: SlackInteraction): Promise<{ result: "approved" | "cancelled" | "decided" | "ignored" | "refused" | "stale"; by?: string }> {
  const action = payload.actions?.[0];
  const decide = Boolean(action?.action_id.startsWith("nabloki_decide_"));
  if (payload.type !== "block_actions" || !action || (!decide && action.action_id !== "nabloki_approve" && action.action_id !== "nabloki_cancel")) return { result: "ignored" };

  let ref: { r?: string; m?: string; k?: string; o?: string } = {};
  try {
    ref = JSON.parse(action.value ?? "{}");
  } catch {
    return { result: "ignored" };
  }
  const run = ref.r ? await getRun(ref.r) : null;
  const pl = run?.locale !== "en";
  const refuse = async (text: string) => {
    await respond(payload.response_url, { response_type: "ephemeral", replace_original: false, text });
    return { result: "refused" as const };
  };
  if (!run || !(ref.m || (decide && ref.k && ref.o))) return refuse(pl ? "Nie znalazłem tej kampanii." : "Campaign not found.");

  // The click must come from the Slack workspace this agency connected…
  const app = (await notifyTargets(run).catch(() => null))?.slackApp;
  const teamId = payload.team?.id ?? payload.user?.team_id;
  if (!app || app.teamId !== teamId) return refuse(pl ? "Ten Slack nie jest połączony z agencją tej kampanii." : "This Slack isn't connected to this campaign's agency.");

  // …from a person who is a member of the agency (matched by their Slack email).
  const info = await call("users.info", { user: payload.user?.id ?? "" }, app.botToken).catch(() => null);
  const email = (info as { user?: { profile?: { email?: string } } } | null)?.user?.profile?.email;
  const member = email ? await getUser(email) : null;
  if (!member || !run.workspaceId || member.workspaceId !== run.workspaceId) {
    return refuse(pl ? `Nie widzę Cię w zespole agencji w Nabloki${email ? ` (${email})` : ""}. Poproś właściciela o zaproszenie na ten adres.` : `You're not on the agency's team in Nabloki${email ? ` (${email})` : ""}. Ask the owner to invite this address.`);
  }

  const who = member.name || member.email;
  const tz = (run.workspaceId ? (await getWorkspace(run.workspaceId))?.timeZone : undefined) ?? "UTC";
  const time = new Date().toLocaleTimeString(pl ? "pl-PL" : "en-GB", { hour: "2-digit", minute: "2-digit", timeZone: tz });

  // A decision card: it only works while that exact decision still waits (its key changes with every new step).
  if (decide) {
    const decision = decisionsFor(run, { locale: run.locale, clientApproval: await clientApprovalRequired(run) }).find((d) => d.key === ref.k);
    const option = decision && SLACK_KINDS.includes(decision.kind) ? decision.options.find((o) => o.id === ref.o) : undefined;
    let outcome: "decided" | "stale" = option ? "decided" : "stale";
    if (option) {
      try {
        for (const a of option.actions) await applyAction(run.id, a, member.email, { clientApproval: a.action === "approve_content" ? await clientApprovalRequired(run) : undefined });
      } catch (err) {
        if (!(err instanceof ActionError)) throw err;
        outcome = "stale";
      }
    }
    const note = outcome === "decided" ? `✅ ${option!.label}: ${who} · ${time}` : pl ? "Ta sprawa została już obsłużona w aplikacji." : "This was already handled in the app.";
    const blocks = (payload.message?.blocks ?? []).map((b) => (b.block_id === `dec:${ref.k}`.slice(0, 255) ? { type: "context", block_id: `done:${ref.k}`.slice(0, 255), elements: [mrkdwn(escape(note))] } : b));
    await respond(payload.response_url, { replace_original: true, text: payload.message?.text ?? note, blocks });
    return { result: outcome, by: member.email };
  }

  const approve = action.action_id === "nabloki_approve";
  let outcome: "approved" | "cancelled" | "stale" = approve ? "approved" : "cancelled";
  // An old button only works on a message still waiting for this decision.
  const message = run.outreach?.deals.flatMap((d) => d.messages).find((m) => m.id === ref.m);
  if (!message || (approve ? message.status !== "awaiting_approval" : message.status !== "awaiting_approval" && message.status !== "scheduled")) {
    outcome = "stale";
  } else {
    try {
      await applyAction(run.id, { action: approve ? "approve" : "cancel", messageId: ref.m! }, member.email);
    } catch (err) {
      if (!(err instanceof ActionError)) throw err;
      outcome = "stale";
    }
  }

  // Replace the buttons with who decided, so the channel sees it's handled.
  const note =
    outcome === "approved"
      ? pl ? `✅ Zatwierdził(a) ${who} · ${time}. Wiadomość wyjdzie w ciągu minuty.` : `✅ Approved by ${who} · ${time}. It goes out within a minute.`
      : outcome === "cancelled"
        ? pl ? `🛑 Nie wysłano (${who} · ${time})` : `🛑 Not sent (${who} · ${time})`
        : pl ? "Ta wiadomość została już obsłużona w aplikacji." : "This message was already handled in the app.";
  const blocks = (payload.message?.blocks ?? []).map((b) => (b.block_id === `msg:${ref.m}` ? { type: "context", block_id: `done:${ref.m}`, elements: [mrkdwn(escape(note))] } : b));
  await respond(payload.response_url, { replace_original: true, text: payload.message?.text ?? note, blocks });
  return { result: outcome, by: member.email };
}
