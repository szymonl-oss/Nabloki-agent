// Webhooks from the managed mailbox's provider: replies (JSON or raw MIME) and
// bounces/complaints. Authenticated with MANAGED_INBOUND_SECRET in a header, the URL
// (?key=) or Basic auth, so it fits most providers without code changes.
import { usefulAttachments } from "./mailer";
import { timingSafeEqual } from "node:crypto";
import { simpleParser, type AddressObject } from "mailparser";
import { notifyWorkspace } from "../notify";
import { listRunsByWorkspace, updateRun } from "../store";
import type { InboundMail } from "./mailer";
import { parseManagedAddress, queueInbound, recordBounce, workspaceForSlug } from "./managed";
import { pushEvent } from "./state";

export function secretOk(request: Request) {
  const secret = process.env.MANAGED_INBOUND_SECRET;
  if (!secret) return false;
  const basic = /^Basic (.+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  const given = request.headers.get("x-nabloki-secret") ?? new URL(request.url).searchParams.get("key") ?? (basic ? Buffer.from(basic, "base64").toString().split(":").slice(1).join(":") : null);
  if (!given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

const addresses = (v: AddressObject | AddressObject[] | undefined) => (Array.isArray(v) ? v : v ? [v] : []).flatMap((a) => a.value.map((x) => x.address?.toLowerCase() ?? "")).filter(Boolean);
const list = (v: unknown) => (Array.isArray(v) ? v.map(String) : typeof v === "string" && v ? v.split(/[\s,]+/) : []);

/** The reply and who it was sent to, from whatever the provider posts. */
export async function parseInbound(request: Request): Promise<{ to: string[]; mail: InboundMail } | null> {
  const type = request.headers.get("content-type") ?? "";
  let raw: string | null = null;
  if (type.includes("message/rfc822")) raw = await request.text();
  else if (type.includes("application/json")) {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return null;
    if (typeof body.raw === "string") raw = body.raw;
    else {
      const from = String(body.from ?? "").toLowerCase();
      return {
        to: list(body.to).map((x) => x.toLowerCase()),
        mail: {
          from: /<([^>]+)>/.exec(from)?.[1] ?? from,
          subject: String(body.subject ?? ""),
          text: String(body.text ?? "").slice(0, 8000),
          messageId: body.messageId ? String(body.messageId) : null,
          inReplyTo: body.inReplyTo ? String(body.inReplyTo) : null,
          references: list(body.references),
          date: typeof body.date === "string" && !Number.isNaN(Date.parse(body.date)) ? new Date(body.date).toISOString() : new Date().toISOString(),
        },
      };
    }
  } else {
    const form = await request.formData().catch(() => null);
    const field = form?.get("body-mime") ?? form?.get("email");
    if (typeof field === "string") raw = field;
  }
  if (!raw) return null;
  const parsed = await simpleParser(raw);
  const header = (name: string) => {
    const v = parsed.headers.get(name);
    return typeof v === "string" ? [v.toLowerCase()] : [];
  };
  const refs = parsed.references;
  return {
    to: [...addresses(parsed.to), ...addresses(parsed.cc), ...header("delivered-to"), ...header("x-original-to")],
    mail: {
      from: parsed.from?.value[0]?.address?.toLowerCase() ?? "",
      subject: parsed.subject ?? "",
      text: (parsed.text ?? "").slice(0, 8000),
      messageId: parsed.messageId ?? null,
      inReplyTo: parsed.inReplyTo ?? null,
      references: Array.isArray(refs) ? refs : refs ? [refs] : [],
      date: (parsed.date ?? new Date()).toISOString(),
      attachments: usefulAttachments(parsed.attachments),
    },
  };
}

/** Puts a reply in its campaign's queue; returns where it went (or null when it's for no one). */
export async function routeInbound(to: string[], mail: InboundMail) {
  for (const address of to) {
    const target = parseManagedAddress(address);
    if (!target) continue;
    const workspaceId = await workspaceForSlug(target.slug);
    if (!workspaceId) continue;
    const runs = await listRunsByWorkspace(workspaceId);
    // The conversation from the plus-address; for the bare address, the creator's latest one.
    const run =
      (target.dealId && runs.find((r) => r.outreach?.deals.some((d) => d.id === target.dealId))) ||
      runs.find((r) => r.outreach?.deals.some((d) => d.email?.toLowerCase() === mail.from));
    if (!run) continue;
    const dealId = target.dealId && run.outreach!.deals.some((d) => d.id === target.dealId) ? target.dealId : null;
    await queueInbound(run.id, dealId, mail);
    return { runId: run.id, dealId };
  }
  return null;
}

/** A bounce or complaint: block the address; pause the account's sending when there are too many. */
export async function handleMailEvent(event: { type?: unknown; email?: unknown; from?: unknown }) {
  const type = event.type === "complaint" ? "complaint" : event.type === "bounce" ? "bounce" : null;
  const email = typeof event.email === "string" ? event.email : null;
  if (!type || !email) return false;
  const slug = typeof event.from === "string" ? parseManagedAddress(event.from)?.slug : undefined;
  const workspaceId = slug ? await workspaceForSlug(slug) : null;
  const pause = await recordBounce(email, workspaceId, type);
  if (pause && workspaceId) {
    for (const run of await listRunsByWorkspace(workspaceId)) {
      if (!run.outreach || run.outreach.paused) continue;
      await updateRun(run.id, (r) => {
        r.outreach!.paused = true;
        pushEvent(r.outreach!, { kind: "paused", detail: "bounces" });
      });
    }
    await notifyWorkspace(
      workspaceId,
      "pl",
      "Nabloki: wstrzymaliśmy wysyłkę z powodu odbić",
      ["Dużo maili wróciło jako niedoręczone. Sprawdź adresy twórców albo podłącz własną skrzynkę, a potem wznów kampanie."],
      "/app",
    ).catch(() => {});
  }
  return true;
}
