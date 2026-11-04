// Stage 4: after publication. Collects results, handles the invoice, rates the
// collaboration and proposes a long-term one to the best creators.
import { collabOf, months, publishes } from "../collabTypes";
import { requiredDocs } from "../payees";
import { videoComments, videoStatsFromUrl, youtubeEnabled } from "../agent/youtube";
import { analyzeComments, demoComments, type CommentsAnalysis } from "./comments";
import { composeBody, gate } from "../outreach/policy";
import type { Deal } from "../outreach/schemas";
import { newMessage, now, pushEvent, replySubject, timeScale, withDeal } from "../outreach/state";
import { shopifyFor } from "../integrations/accounts";
import { salesForCode } from "../production/shopify";
import { getRun } from "../store";
import { portalFooterFor } from "../portal";
import { CHECKPOINT_DAYS, parseCount, rateCollaboration, STATS_REQUEST_DAY } from "./policy";
import type { Results, ResultSnapshot } from "./schemas";
import { apiDirectEnabled, platformOf, postComments, postDetails, recentPosts, type SocialPost } from "../agent/apidirect";
import { postTime } from "../agent/socialMetrics";
import type { Run } from "../agent/schemas";
import { lastPayee, readInvoice, type InvoiceReading } from "../invoices";
import { invoiceFile } from "../portal/actions";

const isYouTube = (url: string | null) => Boolean(url && /youtube\.com|youtu\.be/.test(url));

function messages(lang: string, deal: Deal) {
  const pl = lang === "pl";
  const first = deal.creatorName.split(" ")[0];
  const fee = deal.agreedRate ? `${deal.agreedRate.amount} ${deal.agreedRate.currency}` : "";
  return {
    invoice: pl
      ? `Dziękujemy za publikację, wyszła świetnie! Prześlij proszę fakturę lub rachunek na ${fee}. Płatność realizujemy w ciągu 14 dni.`
      : `Thank you for the post, it turned out great! Please send us your invoice for ${fee}. We pay within 14 days.`,
    stats: pl
      ? `Hej ${first}! Minął tydzień od publikacji. Możesz podesłać statystyki (wyświetlenia, polubienia, komentarze, ewentualnie zrzut ekranu)? Bardzo nam to pomoże w planowaniu kolejnych akcji.`
      : `Hi ${first}! It's been a week since the post went live. Could you share the stats (views, likes, comments, or a screenshot)? It really helps us plan what's next.`,
    nextOffer: pl
      ? `Hej ${first}, wyniki naszej współpracy są naprawdę świetne. Chcielibyśmy zaproponować Ci stałą współpracę jako ambasador(ka) marki: regularne publikacje, nowości jako pierwsza osoba i stały kod. Masz ochotę porozmawiać o szczegółach?`
      : `Hi ${first}, the results of our collaboration were excellent. We'd love to offer you a long-term partnership as a brand ambassador: regular posts, first access to new products and a permanent code. Up for a chat about the details?`,
  };
}

const DAY_MS = 86_400_000;
/** Real campaigns only, and only with the API Direct key. */
const socialData = (run: Run) => !run.demo && apiDirectEnabled();

/** Whether a published post shows it's an ad: Instagram's "Paid partnership" label or the agreed tags. */
export function hasDisclosure(post: Pick<SocialPost, "paidPartnership" | "caption" | "hashtags">, tags: string[]) {
  if (post.paidPartnership) return true;
  const text = `${post.caption} ${post.hashtags.map((h) => `#${h.replace(/^#/, "")}`).join(" ")}`.toLowerCase();
  return tags.some((t) => t.trim() && text.includes(t.trim().toLowerCase()));
}

/** A note for the person when the post isn't marked as an ad (null when it is, or when we can't tell). */
async function missingDisclosure(run: Run, url: string | null, tags: string[]) {
  const platform = url ? platformOf(url) : null;
  if (!url || !socialData(run) || (platform !== "instagram" && platform !== "tiktok") || !tags.length) return null;
  const post = await postDetails(url, { workspaceId: run.workspaceId }).catch(() => null);
  if (!post || hasDisclosure(post, tags)) return null;
  return run.locale === "pl"
    ? `Post nie ma oznaczenia „Płatne partnerstwo” ani tagów: ${tags.join(", ")}.`
    : `The post has no "Paid partnership" label and none of the tags: ${tags.join(", ")}.`;
}

/**
 * Creators sometimes post without telling us. From a day before the posting deadline to a
 * week after it, once a day, look at their newest posts for one after the approval that
 * carries the discount code or names the brand, and record it as the publication.
 */
async function detectPublication(run: Run, deal: Deal) {
  const p = deal.production!;
  if (!socialData(run) || !p.publishDueAt || !deal.email) return;
  const t = now().getTime();
  const due = Date.parse(p.publishDueAt);
  if (t < due - DAY_MS || t > due + 7 * DAY_MS) return;
  if (p.publicationCheckedAt && t - Date.parse(p.publicationCheckedAt) < DAY_MS) return;

  const creator = run.creators.find((c) => c.id === deal.creatorId);
  const approvedAt = Math.max(Date.parse(p.reviews.at(-1)?.at ?? "") || 0, Date.parse(p.clientReview?.decidedAt ?? "") || 0);
  const code = p.discount?.code.toLowerCase() ?? null;
  const brand = run.outreach!.settings.brandName.toLowerCase();
  const handles = (run.brand?.socials ?? []).flatMap((x) => {
    const h = /instagram\.com\/([^/?#]+)|tiktok\.com\/@([^/?#]+)/i.exec(x.url);
    return h ? [(h[1] ?? h[2]).toLowerCase()] : [];
  });
  const matches = (post: SocialPost) => {
    const time = postTime(post.date);
    if (time === null || time < approvedAt) return false;
    const caption = post.caption.toLowerCase();
    return Boolean((code && caption.includes(code)) || caption.includes(brand) || post.mentions.some((m) => handles.includes(m.replace(/^@/, "").toLowerCase())));
  };

  let found: SocialPost | null = null;
  for (const profile of creator?.profiles ?? []) {
    if (profile.platform !== "instagram" && profile.platform !== "tiktok") continue;
    const posts = await recentPosts(profile.platform, profile.url, { workspaceId: run.workspaceId }).catch(() => []);
    found = posts.find(matches) ?? null;
    if (found) break;
  }
  await withDeal(run.id, deal.id, (d, out) => {
    const pp = d.production!;
    pp.publicationCheckedAt = now().toISOString();
    if (!found || pp.stage !== "approved" || !/^https?:\/\//.test(found.url)) return;
    pp.publishedUrl = found.url;
    pp.stage = "published";
    pp.task = null;
    pushEvent(out, { kind: "published", dealId: d.id, detail: `${d.creatorName} (${run.locale === "pl" ? "wykryte automatycznie" : "detected automatically"})` });
  });
}

export async function resultsStep(runId: string) {
  const run = (await getRun(runId))!;
  const o = run.outreach!;
  const scale = timeScale(run);
  const t = now().getTime();

  for (const [index, deal] of o.deals.entries()) {
    const p = deal.production;
    if (p?.stage === "approved") {
      await detectPublication(run, deal);
      continue;
    }
    if (!p || p.stage !== "published" || !deal.email) continue;
    const msgs = messages(deal.language, deal);

    // 1. Start: invoice request if there's a fee, and a look at the post's ad disclosure.
    if (!p.results) {
      const fee = deal.agreedRate;
      const disclosure = await missingDisclosure(run, p.publishedUrl, o.settings.production?.disclosureTags ?? []);
      const footer = fee ? await portalFooterFor(run, deal) : null;
      await withDeal(runId, deal.id, (d, out) => {
        const pp = d.production!;
        if (pp.results) return;
        pp.results = {
          publishedAt: now().toISOString(),
          snapshots: [],
          checkpointsDone: [],
          statsRequestedAt: null,
          invoice: fee ? { status: "requested", amount: fee.amount, currency: fee.currency } : { status: "not_needed", amount: null, currency: null },
          rating: null,
          nextOfferDrafted: false,
        };
        // Publishing without the ad label breaks the rules: a person decides how to ask for it.
        if (disclosure && !pp.task) pp.task = { kind: "disclosure_missing", note: disclosure };
        if (fee) {
          const g = gate(out.settings.autonomy.reply, out.settings, now(), scale.hour);
          d.messages.push(newMessage({ direction: "out", kind: "invoice_request", subject: replySubject(d), body: composeBody(msgs.invoice, out.settings, footer), status: g.status, sendAt: g.sendAt }));
          pushEvent(out, { kind: "invoice_requested", dealId: d.id, detail: d.creatorName });
        }
      });
      continue;
    }

    const r = p.results;
    const since = new Date(r.publishedAt);
    const age = t - since.getTime();

    // Ambassador: after a month (and its invoice), the next month starts with a new brief.
    const settled = r.invoice.status === "paid" || r.invoice.status === "not_needed";
    if (collabOf(o.settings) === "ambassador" && (p.cycle ?? 1) < months(o.settings) && settled && age >= 30 * scale.day) {
      await withDeal(runId, deal.id, (d, out) => {
        const pp = d.production!;
        if (!pp.results || (pp.cycle ?? 1) >= months(out.settings)) return;
        const prod = out.settings.production;
        pp.pastResults = [...(pp.pastResults ?? []), { cycle: pp.cycle ?? 1, results: pp.results, publishedUrl: pp.publishedUrl }];
        pp.cycle = (pp.cycle ?? 1) + 1;
        pp.results = undefined;
        pp.publishedUrl = null;
        pp.brief = null;
        pp.reviews = [];
        pp.clientReview = null;
        pp.remindersSent = 0;
        pp.task = null;
        pp.stage = "contract";
        pp.draftDueAt = new Date(now().getTime() + (prod?.draftDays ?? 10) * scale.day).toISOString();
        pp.publishDueAt = new Date(now().getTime() + (prod?.publishDays ?? 21) * scale.day).toISOString();
        pushEvent(out, { kind: "cycle_started", dealId: d.id, detail: `${d.creatorName} (${run.locale === "pl" ? "miesiąc" : "month"} ${pp.cycle})` });
      });
      continue;
    }

    // Affiliate: after 30 days the commission is worked out in code and the creator invoices it.
    if (collabOf(o.settings) === "affiliate" && r.checkpointsDone.includes(30) && !r.commission) {
      const sales = Math.max(0, ...r.snapshots.filter((x) => x.source === "shopify").map((x) => x.revenue ?? 0)) + (deal.tracking?.value ?? 0);
      const percent = o.settings.commissionPercent ?? 10;
      const amount = Math.round(sales * percent) / 100;
      const footer = amount > 0 ? await portalFooterFor(run, deal) : null;
      await withDeal(runId, deal.id, (d, out) => {
        const rr = d.production!.results!;
        if (rr.commission) return;
        rr.commission = { revenue: sales, percent, amount, currency: out.settings.currency };
        if (amount <= 0) return;
        rr.invoice = { status: "requested", amount, currency: out.settings.currency };
        const pl = d.language === "pl";
        const text = pl
          ? `Dziękujemy! Przez 30 dni od publikacji Twój kod i link przyniosły sprzedaż za ${sales} ${out.settings.currency}. Twoja prowizja (${percent}%) to ${amount} ${out.settings.currency}. Prześlij proszę rachunek lub fakturę na tę kwotę.`
          : `Thank you! In the 30 days after your post, your code and link brought ${sales} ${out.settings.currency} in sales. Your commission (${percent}%) is ${amount} ${out.settings.currency}. Please send an invoice for this amount.`;
        const g = gate(out.settings.autonomy.reply, out.settings, now(), scale.hour);
        d.messages.push(newMessage({ direction: "out", kind: "invoice_request", subject: replySubject(d), body: composeBody(text, out.settings, footer), status: g.status, sendAt: g.sendAt }));
        pushEvent(out, { kind: "invoice_requested", dealId: d.id, detail: `${d.creatorName}: ${amount} ${out.settings.currency}` });
      });
      continue;
    }

    // 2. Checkpoints: YouTube API and Shopify sales from the code.
    const due = CHECKPOINT_DAYS.find((day) => !r.checkpointsDone.includes(day) && age >= day * scale.day);
    if (due !== undefined) {
      const snaps: ResultSnapshot[] = [];
      const at = now().toISOString();
      const platform = p.publishedUrl ? platformOf(p.publishedUrl) : null;
      const official = isYouTube(p.publishedUrl) && youtubeEnabled();
      if (official) {
        const v = await videoStatsFromUrl(p.publishedUrl!).catch(() => null);
        if (v) snaps.push({ at, source: "youtube", ...v, orders: null, revenue: null, currency: null });
      } else if (platform && socialData(run)) {
        // Instagram, TikTok (and YouTube without its own key) through API Direct.
        const post = await postDetails(p.publishedUrl!, { workspaceId: run.workspaceId }).catch(() => null);
        if (post) snaps.push({ at, source: platform, views: post.views, likes: post.likes, comments: post.comments, orders: null, revenue: null, currency: null });
      }
      if (p.discount) {
        if (run.demo) {
          // Deterministic fictional sales, growing over time, varied so every rating shows up.
          const base = [8, 2, 15, 1, 10, 4][index % 6];
          const orders = base * (due === 1 ? 1 : due === 7 ? 3 : 4);
          snaps.push({ at, source: "shopify", views: null, likes: null, comments: null, orders, revenue: orders * 249, currency: o.settings.currency });
        } else if (p.discount.source === "shopify") {
          const shop = await shopifyFor(run);
          const s = shop ? await salesForCode(p.discount.code, since, shop).catch(() => null) : null;
          if (s) snaps.push({ at, source: "shopify", views: null, likes: null, comments: null, orders: s.orders, revenue: s.revenue, currency: s.currency });
        }
      }
      // Comments under the post: YouTube API only (other platforms don't expose them); fictional in demo.
      let comments: CommentsAnalysis | null = null;
      if (run.demo) {
        comments = demoComments(index, run.locale);
      } else if (official || (platform && socialData(run))) {
        const texts = official ? await videoComments(p.publishedUrl!).catch(() => []) : await postComments(p.publishedUrl!, { workspaceId: run.workspaceId }).catch(() => []);
        if (texts.length) {
          const a = await analyzeComments(texts, o.settings.brandName, run.locale).catch(() => null);
          if (a) comments = { ...a, analyzedAt: at, count: texts.length };
        }
      }
      await withDeal(runId, deal.id, (d, out) => {
        const rr = d.production!.results!;
        if (rr.checkpointsDone.includes(due)) return;
        rr.checkpointsDone.push(due);
        rr.snapshots.push(...snaps);
        if (comments) {
          const wasCrisis = rr.comments?.crisis;
          rr.comments = comments;
          // A crisis is always flagged to a person (once), with the agent's summary.
          if (comments.crisis && !wasCrisis && !d.production!.task) d.production!.task = { kind: "comment_alert", note: comments.summary };
        }
        if (snaps.length) pushEvent(out, { kind: "results_collected", dealId: d.id, detail: `${d.creatorName} (${due}d)` });
      });
      continue;
    }

    // 3. Creator-reported stats when the API can't see the post.
    const hasApiViews = r.snapshots.some((s) => s.source !== "creator" && s.source !== "shopify" && s.views !== null);
    // UGC isn't published by the creator: no stats to ask for.
    if (publishes(o.settings) && !hasApiViews && !r.statsRequestedAt && age >= STATS_REQUEST_DAY * scale.day) {
      const footer = await portalFooterFor(run, deal);
      await withDeal(runId, deal.id, (d, out) => {
        const rr = d.production!.results!;
        if (rr.statsRequestedAt) return;
        rr.statsRequestedAt = now().toISOString();
        const g = gate(out.settings.autonomy.followUp, out.settings, now(), scale.hour);
        d.messages.push(newMessage({ direction: "out", kind: "stats_request", subject: replySubject(d), body: composeBody(msgs.stats, out.settings, footer), status: g.status, sendAt: g.sendAt }));
        pushEvent(out, { kind: "stats_requested", dealId: d.id, detail: d.creatorName });
      });
      continue;
    }

    // 4. Rating after a week of data; the best get a long-term offer, which always waits for approval.
    const enoughData = r.checkpointsDone.includes(7) && (r.snapshots.some((s) => s.views !== null) || age >= 30 * scale.day);
    if (!r.rating && enoughData) {
      await withDeal(runId, deal.id, (d, out) => {
        const rr = d.production!.results!;
        if (rr.rating) return;
        rr.rating = rateCollaboration(d, rr, run.locale);
        pushEvent(out, { kind: "rated", dealId: d.id, detail: d.creatorName });
        if (rr.rating.label === "ambassador" && !rr.nextOfferDrafted) {
          rr.nextOfferDrafted = true;
          d.messages.push(newMessage({ direction: "out", kind: "next_offer", subject: replySubject(d), body: composeBody(msgs.nextOffer, out.settings, null), status: "awaiting_approval", sendAt: null }));
          pushEvent(out, { kind: "next_offer_drafted", dealId: d.id, detail: d.creatorName });
        }
      });
    }
  }
}

/** Creator emails after publication: stats and invoices. Returns true if handled. */
export async function resultsInbound(runId: string, dealId: string, analysis: { kind: string; stats: { views: string | null; likes: string | null; comments: string | null } | null }, inbound = "") {
  if (analysis.kind !== "stats" && analysis.kind !== "invoice") return false;
  let reading: InvoiceReading | null = null;
  if (analysis.kind === "invoice") {
    // Read the invoice before a person sees it, so nobody retypes the amount or the account.
    const run = await getRun(runId);
    const deal = run?.outreach?.deals.find((d) => d.id === dealId);
    if (run && deal?.production?.results?.invoice.status === "requested") {
      const file = await invoiceFile(dealId);
      reading = await readInvoice({ text: inbound, file: file && file.type !== "text/plain" ? file : null, currency: deal.agreedRate?.currency ?? run.outreach!.settings.currency, useModel: !run.demo });
      // The demo creator fills in their billing details along with the invoice, as a real one does in the hub.
      if (run.demo && !deal.payee) {
        const country = (run.brand?.market?.country ?? "PL").toUpperCase();
        const at = now().toISOString();
        const docs = Object.fromEntries(requiredDocs(country, { form: "individual", country }).map((x) => [x.kind, { at, value: "demo" }]));
        await withDeal(runId, dealId, (d) => {
          d.payee ??= { form: "individual", legalName: d.creatorName.replace(/\s*\(demo\)/i, ""), country, docs };
        });
      }
      const who = deal.email ?? deal.creatorId;
      const before = run.workspaceId ? await lastPayee(run.workspaceId, who) : null;
      if (before && reading.account) reading.previousAccount = before.account;
    }
  }
  await withDeal(runId, dealId, (d, out) => {
    const r: Results | undefined = d.production?.results;
    if (!r) return;
    if (analysis.kind === "stats" && analysis.stats) {
      const n = (v: string | null) => (v ? parseCount(v) : null);
      r.snapshots.push({ at: now().toISOString(), source: "creator", views: n(analysis.stats.views), likes: n(analysis.stats.likes), comments: n(analysis.stats.comments), orders: null, revenue: null, currency: null });
      pushEvent(out, { kind: "results_collected", dealId: d.id, detail: d.creatorName });
    }
    if (analysis.kind === "invoice" && r.invoice.status === "requested") {
      r.invoice.status = "received";
      if (reading) {
        r.invoice.reading = reading;
        if (reading.amount !== null) {
          r.invoice.amount = reading.amount;
          r.invoice.currency = reading.currency ?? r.invoice.currency;
        }
      }
      // Paying money is always a person's call.
      d.production!.task = { kind: "pay_invoice", note: `${r.invoice.amount ?? ""} ${r.invoice.currency ?? ""}`.trim() };
      pushEvent(out, { kind: "invoice_received", dealId: d.id, detail: d.creatorName });
    }
  });
  return true;
}
