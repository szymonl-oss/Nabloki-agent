// Stage 4: after publication. Collects results, handles the invoice, rates the
// collaboration and proposes a long-term one to the best creators.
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

export async function resultsStep(runId: string) {
  const run = (await getRun(runId))!;
  const o = run.outreach!;
  const scale = timeScale(run);
  const t = now().getTime();

  for (const [index, deal] of o.deals.entries()) {
    const p = deal.production;
    if (!p || p.stage !== "published" || !deal.email) continue;
    const msgs = messages(deal.language, deal);

    // 1. Start: invoice request if there's a fee.
    if (!p.results) {
      const fee = deal.agreedRate;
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

    // 2. Checkpoints: YouTube API and Shopify sales from the code.
    const due = CHECKPOINT_DAYS.find((day) => !r.checkpointsDone.includes(day) && age >= day * scale.day);
    if (due !== undefined) {
      const snaps: ResultSnapshot[] = [];
      const at = now().toISOString();
      if (isYouTube(p.publishedUrl) && youtubeEnabled()) {
        const v = await videoStatsFromUrl(p.publishedUrl!).catch(() => null);
        if (v) snaps.push({ at, source: "youtube", ...v, orders: null, revenue: null, currency: null });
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
      } else if (isYouTube(p.publishedUrl) && youtubeEnabled()) {
        const texts = await videoComments(p.publishedUrl!).catch(() => []);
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
    const hasApiViews = r.snapshots.some((s) => s.source === "youtube");
    if (!hasApiViews && !r.statsRequestedAt && age >= STATS_REQUEST_DAY * scale.day) {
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
export async function resultsInbound(runId: string, dealId: string, analysis: { kind: string; stats: { views: string | null; likes: string | null; comments: string | null } | null }) {
  if (analysis.kind !== "stats" && analysis.kind !== "invoice") return false;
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
      // Paying money is always a person's call.
      d.production!.task = { kind: "pay_invoice", note: `${r.invoice.amount ?? ""} ${r.invoice.currency ?? ""}`.trim() };
      pushEvent(out, { kind: "invoice_received", dealId: d.id, detail: d.creatorName });
    }
  });
  return true;
}
