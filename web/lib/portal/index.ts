// The creator's own page for one collaboration: address, contract, brief, draft,
// post, stats and invoice in one place instead of scattered emails. The link is
// `${dealId}.${hmac}`; we store only a nonce, so a leaked database alone can't
// rebuild links, and a new nonce turns the old link off.
import { requiredDocs } from "../payees";
import { collabOf, needsDraft } from "../collabTypes";
import { freeSlots, rewardOf } from "../rewards";
import { trackedUrl } from "../tracking";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { Run } from "../agent/schemas";
import { kvGet, kvSet } from "../kv";
import type { Deal, Message } from "../outreach/schemas";
import { siteUrl } from "../site";
import type { Workspace } from "../workspace";

export type PortalRecord = {
  dealId: string;
  runId: string;
  workspaceId: string | null;
  nonce: string;
  createdAt: string;
  lastViewedAt: string | null;
};

const COLLECTION = "creatorPortals";

/** NABLOKI_SECRET_KEY when set; otherwise a random secret kept for this installation. */
async function secret() {
  const env = process.env.NABLOKI_SECRET_KEY;
  if (env && env.length >= 16) return env;
  const stored = await kvGet<{ value: string }>("system", "portalSecret");
  if (stored) return stored.value;
  const value = randomBytes(32).toString("base64url");
  await kvSet("system", "portalSecret", { value });
  return value;
}

const mac = async (r: Pick<PortalRecord, "dealId" | "nonce">) => createHmac("sha256", await secret()).update(`portal:${r.dealId}:${r.nonce}`).digest("base64url").slice(0, 32);

export const getPortal = (dealId: string) => kvGet<PortalRecord>(COLLECTION, dealId);

/** The deal's portal, created on first use. */
export async function ensurePortal(run: Pick<Run, "id" | "workspaceId">, dealId: string) {
  const existing = await getPortal(dealId);
  if (existing) return existing;
  const record: PortalRecord = { dealId, runId: run.id, workspaceId: run.workspaceId ?? null, nonce: randomBytes(9).toString("base64url"), createdAt: new Date().toISOString(), lastViewedAt: null };
  await kvSet(COLLECTION, dealId, record);
  return record;
}

/** A new link; the old one stops working. */
export async function rotatePortal(run: Pick<Run, "id" | "workspaceId">, dealId: string) {
  const record = { ...(await ensurePortal(run, dealId)), nonce: randomBytes(9).toString("base64url"), lastViewedAt: null };
  await kvSet(COLLECTION, dealId, record);
  return record;
}

export const portalToken = async (r: PortalRecord) => `${r.dealId}.${await mac(r)}`;

// The creator's hub in their own language when the interface has it, else English.
const PORTAL_LOCALES = ["pl", "en", "de", "es", "fr", "it", "pt", "nl"];
const portalLocale = (deal: Pick<Deal, "language">) => (PORTAL_LOCALES.includes(deal.language?.toLowerCase()) ? deal.language.toLowerCase() : "en");

export async function portalUrl(run: Pick<Run, "id" | "workspaceId">, deal: Pick<Deal, "id" | "language">, origin = siteUrl) {
  return `${origin.replace(/\/$/, "")}/${portalLocale(deal)}/portal/${await portalToken(await ensurePortal(run, deal.id))}`;
}

/** The footer for this deal's emails (creates the portal on first use). */
export const portalFooterFor = async (run: Pick<Run, "id" | "workspaceId">, deal: Pick<Deal, "id" | "language">) => portalFooter(deal, await portalUrl(run, deal));

/** Footer added to the emails that ask the creator for something. */
export function portalFooter(deal: Pick<Deal, "language">, url: string) {
  return deal.language === "pl"
    ? `Wszystko (dane do współpracy, umowa, szkic, link do publikacji, statystyki, faktura) możesz też załatwić w swoim panelu współpracy:\n${url}`
    : `You can also handle everything (your details, agreement, draft, post link, stats, invoice) in your collaboration hub:\n${url}`;
}

export async function resolvePortal(token: string): Promise<PortalRecord | null> {
  const m = /^([A-Za-z0-9_-]{6,64})\.([A-Za-z0-9_-]{32})$/.exec(token);
  if (!m) return null;
  const record = await getPortal(m[1]);
  if (!record) return null;
  const expected = Buffer.from(await mac(record));
  const given = Buffer.from(m[2]);
  return expected.length === given.length && timingSafeEqual(expected, given) ? record : null;
}

export async function markViewed(record: PortalRecord) {
  // At most once a minute, so polling doesn't rewrite the record all the time.
  if (record.lastViewedAt && Date.now() - Date.parse(record.lastViewedAt) < 60_000) return;
  await kvSet(COLLECTION, record.dealId, { ...record, lastViewedAt: new Date().toISOString() });
}

// ---- What the creator sees ----

export type DraftStatus = "not_yet" | "waiting" | "submitted" | "changes" | "client" | "approved";

export type PortalView = {
  agency: { name: string; logoUrl: string | null; brandColor: string };
  brand: string;
  creatorName: string;
  campaign: { name: string; formats: string[] };
  fee: { amount: number; currency: string } | null;
  discount: { code: string; percent: number } | null;
  draftDueAt: string | null;
  publishDueAt: string | null;
  postingDate: string | null;
  address: string | null;
  /** The address can't change once the parcel is on its way. */
  addressLocked: boolean;
  /** Billing: shown when the creator is paid; the papers the brand needs before paying. */
  billing: {
    payee: { form: "individual" | "company"; legalName: string; country: string; taxId: string | null; vatId: string | null } | null;
    defaultCountry: string;
    docs: { kind: string; label: string; why: string; file: boolean; done: boolean }[];
  } | null;
  /** The kind of collaboration: UGC has no publication, an event has no draft. */
  collab: "post" | "ugc" | "ambassador" | "affiliate" | "event" | "giveaway";
  /** What the creator gets: decides the first step (address, visit time, nothing). */
  reward: "product" | "visit" | "digital" | "event" | "cash";
  /** A visit: the times on offer, and the one picked (it can change until the agreement is sent). */
  slots: string[];
  booking: string | null;
  bookingLocked: boolean;
  /** Digital access (shown once the agreement is accepted) and the creator's own link. */
  access: string | null;
  trackedLink: string | null;
  where: string | null;
  contract: { status: "preparing" | "sent" | "accepted"; text: string | null };
  brief: string | null;
  draft: { status: DraftStatus; feedback: string | null; submissions: { at: string; text: string }[] };
  publishedUrl: string | null;
  canPublish: boolean;
  results: {
    stats: { at: string; views: number | null; likes: number | null; comments: number | null }[];
    invoice: { status: "not_needed" | "requested" | "received" | "paid"; amount: number | null; currency: string | null; fileName: string | null };
  } | null;
  messages: { at: string; direction: "in" | "out"; body: string }[];
  closed: boolean;
};

const sent = (m: Message) => m.direction === "out" && m.status === "sent";

/**
 * Only what this creator should see: their own collaboration, and only messages the
 * agency actually sent (a draft waiting for approval stays invisible here too).
 */
export function portalView(run: Run, deal: Deal, workspace: Workspace | null): PortalView {
  const o = run.outreach!;
  const p = deal.production;
  const campaign = run.campaigns.find((c) => c.id === deal.campaignId);
  const lastReview = p?.reviews.at(-1);
  const feedbackAfter = lastReview ? [...deal.messages].reverse().find((m) => sent(m) && m.kind === "feedback" && m.createdAt >= lastReview.at) : undefined;
  const briefSent = deal.messages.some((m) => sent(m) && m.kind === "brief");

  let status: DraftStatus = "not_yet";
  if (p && briefSent) {
    if (!lastReview) status = "waiting";
    else if (p.clientReview?.status === "pending") status = "client";
    else if (feedbackAfter && (p.stage === "approved" || p.stage === "published")) status = "approved";
    else if (feedbackAfter && p.stage === "content") status = "changes";
    else status = "submitted";
  }

  return {
    agency: { name: workspace?.name ?? o.settings.brandName, logoUrl: workspace?.logoUrl ?? null, brandColor: workspace?.brandColor ?? "#8b5cf6" },
    brand: o.settings.brandName,
    creatorName: deal.creatorName,
    campaign: { name: campaign?.name ?? "", formats: campaign?.formats.slice(0, 3) ?? [] },
    fee: deal.agreedRate,
    discount: p?.discount ? { code: p.discount.code, percent: p.discount.percent } : null,
    draftDueAt: p?.draftDueAt ?? null,
    publishDueAt: p?.publishDueAt ?? null,
    postingDate: p?.postingDate ?? null,
    address: p?.address ?? null,
    addressLocked: Boolean(p && p.shipping.status !== "waiting_address"),
    reward: rewardOf(o.settings),
    collab: collabOf(o.settings),
    billing: deal.agreedRate || collabOf(o.settings) === "affiliate"
      ? {
          payee: deal.payee ? { form: deal.payee.form, legalName: deal.payee.legalName, country: deal.payee.country, taxId: deal.payee.taxId ?? null, vatId: deal.payee.vatId ?? null } : null,
          defaultCountry: (run.creators.find((c) => c.id === deal.creatorId)?.country ?? run.brand?.market?.country ?? "").toUpperCase().slice(0, 2),
          docs: requiredDocs(run.brand?.market?.country ?? "US", deal.payee).map((d) => ({ kind: d.kind, label: deal.language === "pl" ? d.label.pl : d.label.en, why: deal.language === "pl" ? d.why.pl : d.why.en, file: d.file, done: Boolean(deal.payee?.docs[d.kind]) })),
        }
      : null,
    slots: freeSlots(o.settings, o.deals, deal.id),
    booking: p?.booking?.slot ?? null,
    bookingLocked: Boolean(p?.contract),
    access: p?.contract?.status === "accepted" ? (p.access?.code ?? null) : null,
    trackedLink: p && deal.tracking?.code ? trackedUrl(deal.tracking.code) : null,
    where: o.settings.facts?.where ?? null,
    contract: !p?.contract || p.contract.status === "draft" || p.contract.status === "approved"
      ? { status: "preparing", text: null }
      : { status: p.contract.status === "accepted" ? "accepted" : "sent", text: p.contract.text },
    brief: briefSent ? (p?.brief?.text ?? null) : null,
    draft: { status, feedback: status === "changes" ? (feedbackAfter?.body ?? null) : null, submissions: (p?.reviews ?? []).map((r) => ({ at: r.at, text: r.submission })) },
    publishedUrl: p?.publishedUrl ?? null,
    // Event coverage has no draft: it can be posted as soon as the brief is out.
    canPublish: Boolean(p && p.stage === "approved" && (status === "approved" || !needsDraft(o.settings))),
    results: p?.results
      ? {
          stats: p.results.snapshots.filter((s) => s.source === "creator").map((s) => ({ at: s.at, views: s.views, likes: s.likes, comments: s.comments })),
          invoice: { status: p.results.invoice.status, amount: p.results.invoice.amount, currency: p.results.invoice.currency, fileName: p.results.invoice.file?.name ?? null },
        }
      : null,
    messages: deal.messages
      .filter((m) => sent(m) || m.direction === "in")
      .slice(-30)
      .map((m) => ({ at: m.sentAt ?? m.createdAt, direction: m.direction, body: m.body })),
    closed: ["declined", "opted_out", "stopped", "no_response"].includes(deal.status),
  };
}
