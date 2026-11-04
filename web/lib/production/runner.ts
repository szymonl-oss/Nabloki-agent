// Stage 3: from "agreed" to "published". Runs inside the negotiator's tick.
import { payeeClauses } from "../payees";
import { afterApproval, collabClauses, collabIssues, collabOf, needsDraft, publishes } from "../collabTypes";
import type { Run } from "../agent/schemas";
import { composeBody, gate } from "../outreach/policy";
import type { Deal } from "../outreach/schemas";
import { newMessage, now, pushEvent, replySubject, timeScale, withDeal } from "../outreach/state";
import { getRun } from "../store";
import { claudeProductionEngine, demoProductionEngine, type ProductionContext, type ProductionEngine } from "./engine";
import { checkContent, defaultProductionSettings, discountCodeFor, fillTemplate, isContractAcceptance, mergeReview } from "./policy";
import type { Production, ProductionReply } from "./schemas";
import { shippingFor, shopifyFor } from "../integrations/accounts";
import { buyLabel, parseAddress, quoteShipment, shipmentStatus, type ShippingAccount } from "../shipping";
import { undoMs } from "../outreach/actions";
import { homeCountry } from "../markets";
import { detailsReady, freeSlots, matchSlot, needsShipping, rewardOf, rewardText } from "../rewards";
import { ensureTracking, trackedUrl } from "../tracking";
import { campaignRules, contractClauses } from "../rules";
import { createDiscountCode, createSeedingDraftOrder } from "./shopify";
import { resultsInbound } from "../results/runner";
import { clientApprovalRequired, sendToClient } from "./clientReview";
import { portalFooterFor } from "../portal";
import { clock, videoLinkIn, watchVideo } from "../video";
import type { ContentReview } from "./schemas";

const MAX_CHANGE_ROUNDS = 2;

let engineOverride: ProductionEngine | null = null;
export function setProductionEngineForTests(e: ProductionEngine | null) {
  engineOverride = e;
}
const engineFor = (run: Run) => engineOverride ?? (run.demo ? demoProductionEngine : claudeProductionEngine);

const fmtDate = (d: Date, locale: string) => d.toLocaleDateString(locale === "pl" ? "pl-PL" : "en-GB", { day: "numeric", month: "long", year: "numeric" });

function context(run: Run, deal: Deal): ProductionContext | null {
  const creator = run.creators.find((c) => c.id === deal.creatorId);
  const campaign = run.campaigns.find((c) => c.id === deal.campaignId);
  const o = run.outreach;
  if (!creator || !campaign || !run.brand || !o) return null;
  return {
    brand: run.brand,
    campaign,
    creator,
    deal,
    settings: o.settings,
    production: o.settings.production ?? defaultProductionSettings({ brand: run.brand, locale: run.locale, reward: rewardOf(o.settings) }),
    locale: run.locale,
  };
}

function emptyProduction(): Production {
  return {
    stage: "details",
    address: null,
    postingDate: null,
    contract: null,
    shipping: { status: "waiting_address", orderRef: null },
    discount: null,
    brief: null,
    draftDueAt: null,
    publishDueAt: null,
    remindersSent: 0,
    reviews: [],
    publishedUrl: null,
    task: null,
  };
}

/** Called on every tick: moves each agreed deal one step further where it can. */
export async function productionStep(runId: string) {
  const run = (await getRun(runId))!;
  const o = run.outreach!;
  const engine = engineFor(run);
  const scale = timeScale(run);
  const locale = run.locale;

  for (const deal of o.deals) {
    if (deal.status !== "agreed" || !deal.email) continue;
    // Don't start production while the agreement reply itself still waits to go out.
    if (!deal.production && deal.messages.some((m) => m.status === "scheduled" || m.status === "awaiting_approval")) continue;
    const ctx = context(run, deal);
    if (!ctx) continue;

    // 1. Start: discount code, contract draft and a request for address + date.
    if (!deal.production) {
      let discount: Production["discount"] = null;
      if (ctx.production.discountPercent > 0) {
        const code = discountCodeFor(deal.creatorName);
        let source: "shopify" | "local" = "local";
        const shop = run.demo ? null : await shopifyFor(run);
        if (shop) {
          try {
            await createDiscountCode(code, ctx.production.discountPercent, `Nabloki: ${deal.creatorName}`, shop);
            source = "shopify";
          } catch (err) {
            console.error("shopify discount failed", err);
          }
        }
        discount = { code, percent: ctx.production.discountPercent, source };
      }
      let request: string;
      try {
        request = await engine.detailsRequest(ctx);
      } catch (err) {
        console.error("detailsRequest failed", err);
        continue;
      }
      const footer = await portalFooterFor(run, deal);
      // Every collaboration gets its own link: sign-ups, bookings and installs count per creator.
      await ensureTracking(run, deal);
      await withDeal(runId, deal.id, (d, out) => {
        if (d.production) return;
        out.settings.production ??= ctx.production;
        const p = emptyProduction();
        p.discount = discount;
        // Nothing to ship for a visit, digital access, an event or a fee only.
        if (!needsShipping(out.settings)) p.shipping = { status: "not_needed", orderRef: null };
        // Digital access: one code or invite link from the pool, never the same twice.
        if (rewardOf(out.settings) === "digital" && out.settings.accessCodes?.length) {
          const used = new Set(out.deals.map((x) => x.production?.access?.code).filter(Boolean));
          const code = out.settings.accessCodes.find((c) => !used.has(c));
          if (code) p.access = { code };
        }
        d.production = p;
        const g = gate(out.settings.autonomy.reply, out.settings, now(), scale.hour);
        d.messages.push(newMessage({ direction: "out", kind: "details_request", subject: replySubject(d), body: composeBody(request, out.settings, footer), status: g.status, sendAt: g.sendAt }));
        pushEvent(out, { kind: "production_started", dealId: d.id, detail: d.creatorName });
      });
      continue;
    }

    const p = deal.production;

    // 2. Shipping as soon as the address is known (in parallel with the contract).
    if (p.address && p.shipping.status === "waiting_address" && needsShipping(ctx.settings)) {
      let status: Production["shipping"]["status"] = "manual";
      let orderRef: string | null = null;
      let quote: Production["shipping"]["quote"] = null;
      let note = p.address;
      const shop = run.demo || !ctx.production.shopifyVariantIds.length ? null : await shopifyFor(run);
      const carrier = run.demo || shop ? null : await shippingFor(run);
      if (carrier) {
        // A parcel through the carrier account: the agent prepares it, a person clicks "Ship".
        const to = parseAddress(p.address, ctx.creator.country ?? run.brand?.market?.country ?? homeCountry(ctx.settings.currency));
        if (to) {
          try {
            quote = { ...(await quoteShipment(carrier, { ...to, email: deal.email ?? undefined })), at: now().toISOString() };
            status = "quoted";
          } catch (err) {
            console.error("shipping quote failed", err);
            note = `${p.address}\n\n${locale === "pl" ? "Nie udało się wycenić paczki" : "Couldn't price the parcel"}: ${(err as Error).message.slice(0, 200)}`;
          }
        } else {
          note = `${p.address}\n\n${locale === "pl" ? "Nie udało się odczytać adresu dla kuriera" : "Couldn't read the address for the carrier"}`;
        }
      } else if (shop) {
        try {
          orderRef = await createSeedingDraftOrder(ctx.production.shopifyVariantIds, `${deal.creatorName} (${deal.email})\n${p.address}\nNabloki: ${ctx.campaign.name}`, shop);
          status = "ordered";
        } catch (err) {
          console.error("shopify draft order failed", err);
        }
      } else if (run.demo) {
        status = "ordered";
        orderRef = `#D${deal.id.slice(0, 4).toUpperCase()}`;
      }
      await withDeal(runId, deal.id, (d, out) => {
        const pp = d.production!;
        if (pp.shipping.status !== "waiting_address") return;
        pp.shipping = { status, orderRef, quote };
        if (status === "manual" && !pp.task) pp.task = { kind: "ship_manually", note };
        if (status === "quoted" && !pp.task) pp.task = { kind: "ship_label", note: "" };
        pushEvent(out, { kind: status === "ordered" ? "order_created" : status === "quoted" ? "shipping_quoted" : "ship_manually", dealId: d.id, detail: d.creatorName });
      });
    }

    // 2b. "Ship" was clicked and the undo window has passed: buy the label, tell the creator.
    if (p.shipping.status === "approved" && p.shipping.quote && now().getTime() - Date.parse(p.shipping.approvedAt ?? "") >= undoMs()) {
      await shipParcel(run, deal, ctx.creator.name);
    }
    // 2c. The parcel is on its way: look at the carrier's tracking a few times a day.
    if (p.shipping.status === "shipped" && p.shipping.quote && !p.shipping.deliveredAt && now().getTime() - Date.parse(p.shipping.checkedAt ?? "1970-01-01") >= 6 * scale.hour) {
      const carrier = await shippingFor(run);
      const state = carrier ? await shipmentStatus(carrier, p.shipping.quote.shipmentId).catch(() => null) : null;
      await withDeal(runId, deal.id, (d, out) => {
        const s = d.production!.shipping;
        s.checkedAt = now().toISOString();
        if (state === "delivered" && !s.deliveredAt) {
          s.deliveredAt = now().toISOString();
          pushEvent(out, { kind: "delivered", dealId: d.id, detail: d.creatorName });
        }
      });
    }

    // 3. What we need from the creator is in (an address for a parcel, a time for a visit)
    //    → contract draft for the brand to approve (contracts always need a person).
    if (detailsReady(p, ctx.settings) && !p.contract) {
      // After a visit the creator needs a few days to make the content.
      const after = p.booking ? Date.parse(p.booking.slot) + 3 * scale.day : 0;
      const draftDue = new Date(Math.max(now().getTime() + ctx.production.draftDays * scale.day, after));
      const publishDue = p.postingDate && !Number.isNaN(Date.parse(p.postingDate)) ? new Date(p.postingDate) : new Date(now().getTime() + ctx.production.publishDays * scale.day);
      const fee = deal.agreedRate
        ? `${deal.agreedRate.amount} ${deal.agreedRate.currency}`
        : collabOf(ctx.settings) === "affiliate"
          ? locale === "pl" ? `prowizja ${ctx.settings.commissionPercent ?? 10}% od sprzedaży` : `${ctx.settings.commissionPercent ?? 10}% commission on sales`
          : locale === "pl" ? "produkty (barter)" : "products (gifting)";
      const text = fillTemplate(ctx.production.contractTemplate, {
        brand: ctx.settings.brandName,
        creator: deal.creatorName,
        email: deal.email,
        campaign: ctx.campaign.name,
        deliverables: ctx.campaign.formats.slice(0, 2).join(", "),
        draftDue: fmtDate(draftDue, locale),
        publishDue: fmtDate(publishDue, locale),
        fee,
        products: rewardText(ctx.settings, p, ctx.production.productsText, locale),
        disclosure: ctx.production.disclosureTags.join(", "),
      });
      // Regulated industries: the creator confirms their age and their audience's, and the required text.
      const payer = ctx.brand.market?.country ?? "US";
      const clauses = [...collabClauses(ctx.settings, deal.language), ...(deal.agreedRate || collabOf(ctx.settings) === "affiliate" ? payeeClauses(payer, deal.payee, deal.language) : []), ...contractClauses(campaignRules(run), deal.language)];
      const heading = deal.language === "pl" ? "Postanowienia dodatkowe:" : "Additional terms:";
      const contractText = clauses.length ? `${text}\n\n${heading}\n${clauses.map((c, i) => `${String.fromCharCode(97 + i)}) ${c}`).join("\n")}` : text;
      await withDeal(runId, deal.id, (d, out) => {
        const pp = d.production!;
        if (pp.contract) return;
        pp.stage = "contract";
        pp.contract = { text: contractText, status: "draft" };
        pp.draftDueAt = draftDue.toISOString();
        pp.publishDueAt = publishDue.toISOString();
        pp.task = { kind: "approve_contract", note: "" };
        pushEvent(out, { kind: "contract_ready", dealId: d.id, detail: d.creatorName });
      });
      continue;
    }

    // 4. Contract accepted → brief.
    if (p.contract?.status === "accepted" && !p.brief) {
      let brief: string;
      try {
        brief = await engine.brief({
          ...ctx,
          trackedLink: deal.tracking?.code ? trackedUrl(deal.tracking.code) : null,
          accessCode: p.access?.code ?? null,
          discountCode: p.discount?.code ?? null,
          draftDue: fmtDate(new Date(p.draftDueAt!), locale),
          publishDue: fmtDate(new Date(p.publishDueAt!), locale),
        });
      } catch (err) {
        console.error("brief failed", err);
        continue;
      }
      const footer = await portalFooterFor(run, deal);
      await withDeal(runId, deal.id, (d, out) => {
        const pp = d.production!;
        if (pp.brief) return;
        pp.brief = { text: brief, sentAt: null };
        // Event coverage goes live without a draft; everything else sends a draft first.
        pp.stage = needsDraft(out.settings) ? "content" : "approved";
        const g = gate(out.settings.autonomy.reply, out.settings, now(), scale.hour);
        d.messages.push(newMessage({ direction: "out", kind: "brief", subject: replySubject(d), body: composeBody(brief, out.settings, footer), status: g.status, sendAt: g.sendAt }));
        pushEvent(out, { kind: "brief_sent", dealId: d.id, detail: d.creatorName });
      });
      continue;
    }

    // 5. Deadlines: one reminder a day before the draft is due, escalate when overdue.
    if (p.stage === "content" && p.draftDueAt && !p.reviews.length) {
      const due = new Date(p.draftDueAt).getTime();
      const t = now().getTime();
      if (p.remindersSent === 0 && t > due - scale.day) {
        const footer = await portalFooterFor(run, deal);
        await withDeal(runId, deal.id, (d, out) => {
          const pp = d.production!;
          if (pp.remindersSent) return;
          pp.remindersSent = 1;
          const body =
            d.language === "pl"
              ? `Hej! Przypominam, że szkic do akceptacji czekamy do ${fmtDate(new Date(pp.draftDueAt!), locale)}. Gdyby coś było niejasne w briefie, pisz śmiało.`
              : `Hi! A friendly reminder that we're expecting your draft by ${fmtDate(new Date(pp.draftDueAt!), locale)}. If anything in the brief is unclear, just ask.`;
          const g = gate(out.settings.autonomy.followUp, out.settings, now(), scale.hour);
          d.messages.push(newMessage({ direction: "out", kind: "reminder", subject: replySubject(d), body: composeBody(body, out.settings, footer), status: g.status, sendAt: g.sendAt }));
          pushEvent(out, { kind: "reminder", dealId: d.id, detail: d.creatorName });
        });
      } else if (t > due + 2 * scale.day && !p.task) {
        await withDeal(runId, deal.id, (d, out) => {
          d.production!.task = { kind: "overdue", note: "" };
          pushEvent(out, { kind: "overdue", dealId: d.id, detail: d.creatorName });
        });
      }
    }
  }
}

/** Buys the label for the approved quote; the tracking number goes to the creator (part of the "Ship" click). */
async function shipParcel(run: Run, deal: Deal, creatorName: string) {
  const carrier: ShippingAccount | null = await shippingFor(run);
  const quote = deal.production!.shipping.quote!;
  let label: Awaited<ReturnType<typeof buyLabel>> | null = null;
  let error: string | null = carrier ? null : "no_shipping_account";
  if (carrier) {
    try {
      label = await buyLabel(carrier, quote);
    } catch (err) {
      error = (err as Error).message.slice(0, 200);
    }
  }
  const footer = label ? await portalFooterFor(run, deal) : null;
  await withDeal(run.id, deal.id, (d, out) => {
    const pp = d.production!;
    if (pp.shipping.status !== "approved") return;
    const pl = d.language === "pl";
    if (!label) {
      pp.shipping.status = "manual";
      pp.task = { kind: "ship_manually", note: `${pp.address ?? ""}\n\n${run.locale === "pl" ? "Nie udało się kupić etykiety" : "Couldn't buy the label"}: ${error}` };
      pushEvent(out, { kind: "ship_failed", dealId: d.id, detail: `${d.creatorName}: ${error}` });
      return;
    }
    pp.shipping = { ...pp.shipping, status: "shipped", tracking: { code: label.trackingCode, url: label.trackingUrl, labelUrl: label.labelUrl }, checkedAt: now().toISOString() };
    if (pp.task?.kind === "ship_label") pp.task = null;
    const first = creatorName.split(" ")[0];
    const where = `${quote.carrier}, ${label.trackingCode}${label.trackingUrl ? `\n${label.trackingUrl}` : ""}`;
    const body = pl
      ? `Hej ${first}! Paczka do Ciebie jest już nadana. Numer przesyłki: ${where}`
      : `Hi ${first}! Your parcel is on its way. Tracking: ${where}`;
    // Pre-approved by the "Ship" click, whose card said the creator gets the tracking number.
    d.messages.push(newMessage({ direction: "out", kind: "tracking", subject: replySubject(d), body: composeBody(body, out.settings, footer), status: "scheduled", sendAt: now().toISOString() }));
    pushEvent(out, { kind: "shipped", dealId: d.id, detail: `${d.creatorName}: ${quote.carrier} ${label.trackingCode}`, by: pp.shipping.approvedBy ?? undefined });
  });
}

/** Handles a creator email for a deal in production. Returns true if it was handled here. */
export async function productionInbound(runId: string, dealId: string, inbound: string) {
  const run = (await getRun(runId))!;
  const deal = run.outreach!.deals.find((d) => d.id === dealId);
  if (!deal?.production) return false;
  const ctx = context(run, deal);
  if (!ctx) return false;
  const engine = engineFor(run);
  const p = deal.production;

  // Contract acceptance is recognised in code too, so it doesn't depend on the model.
  let analysis = await engine.analyzeReply({ ...ctx, inbound }).catch((err) => {
    console.error("production analyzeReply failed", err);
    return null;
  });
  if (p.contract?.status === "sent" && isContractAcceptance(inbound)) {
    analysis = { kind: "contract_accepted", address: null, postingDate: null, visitSlot: null, submission: null, publishedUrl: null, reply: null, stats: null };
  }
  if (!analysis) {
    await withDeal(runId, dealId, (d) => {
      d.production!.task = { kind: "check_message", note: inbound.slice(0, 300) };
    });
    return true;
  }
  return applyProductionReply(runId, dealId, analysis, inbound);
}

/**
 * Moves a deal forward from what the creator sent: an email the model read, or a
 * form in the creator's portal (already structured, no model needed).
 */
export async function applyProductionReply(runId: string, dealId: string, analysis: ProductionReply, inbound: string) {
  const run = (await getRun(runId))!;
  const deal = run.outreach!.deals.find((d) => d.id === dealId);
  if (!deal?.production) return false;
  const ctx = context(run, deal);
  if (!ctx) return false;
  const engine = engineFor(run);
  const scale = timeScale(run);
  const p = deal.production;

  if (await resultsInbound(runId, dealId, analysis, inbound)) return true;

  if (analysis.kind === "draft_submission" && analysis.submission) {
    const ugc = !publishes(ctx.settings);
    const discountCode = ugc ? null : (p.discount?.code ?? null);
    const checkSettings = ugc ? { ...ctx.production, disclosureTags: [] } : ctx.production;
    const rules = campaignRules(run);
    const codeCheck = (seen?: { disclosure?: boolean; code?: boolean }) => {
      const c = checkContent({ submission: analysis.submission!, settings: checkSettings, discountCode, avoid: ctx.brand.avoid, locale: run.locale, rules, seen });
      c.issues.push(...collabIssues(analysis.submission!, ctx.settings, run.locale === "pl"));
      c.blocking = c.issues.length > 0;
      return c;
    };
    // A video draft: the agent watches it (frames, and the words when transcription is set up).
    const link = videoLinkIn(analysis.submission);
    const watched = link ? await watchVideo(link, deal.language).catch(() => null) : null;
    let video: ContentReview["video"] = link ? { url: link, watched: false, heard: false, reason: watched && !watched.ok ? watched.reason : "cant_download", findings: [] } : null;
    let check = codeCheck();
    let model: { verdict: "approve" | "changes" | "escalate"; issues: string[]; feedback: string } | null = null;
    if (watched?.ok) {
      const vr = await engine
        .reviewVideo({ ...ctx, brief: p.brief?.text ?? "", caption: analysis.submission, frames: watched.frames, transcript: watched.transcript, duration: watched.duration, discountCode, requiredTags: checkSettings.disclosureTags, requiredLines: rules.flatMap((r) => r.disclaimers) })
        .catch(() => null);
      if (vr) {
        video = { url: watched.url, watched: true, heard: Boolean(watched.transcript), summary: vr.summary, findings: vr.findings };
        // The watched video answers the label and code questions (with the moment), so the caption
        // isn't checked for them again; whatever the model says, a missing one is never approved.
        check = codeCheck({ disclosure: true, code: true });
        const pl = run.locale === "pl";
        const said = (re: RegExp) => vr.findings.some((f) => re.test(f.issue));
        const missing = [
          ...(!vr.disclosureSeen && checkSettings.disclosureTags.length && !said(/oznacz|reklam|label|disclos|#ad\b|sponsor/i) ? [pl ? `Brak oznaczenia reklamy (${checkSettings.disclosureTags.join(" lub ")}).` : `Missing ad disclosure (${checkSettings.disclosureTags.join(" or ")}).`] : []),
          ...(discountCode && vr.codeSeen === false && !said(/kod|code/i) ? [pl ? `Brak kodu rabatowego ${discountCode}.` : `Missing discount code ${discountCode}.`] : []),
        ];
        model = { verdict: missing.length && vr.verdict === "approve" ? "changes" : vr.verdict, issues: [...vr.findings.map((f) => `${clock(f.at)}: ${f.issue}`), ...missing], feedback: vr.feedback };
      }
    }
    model ??= await engine
      .reviewContent({ ...ctx, submission: analysis.submission, brief: p.brief?.text ?? "", codeIssues: check.issues })
      .catch(() => ({ verdict: "escalate" as const, issues: [], feedback: "" }));
    let review = mergeReview(model, check, run.locale);
    // A video nobody could watch is never approved by the agent: a person looks at it.
    if (video && !video.watched && review.verdict === "approve") review = { ...review, verdict: "escalate" };
    // After two rounds of changes a person decides, so the creator isn't stuck in a loop.
    if (review.verdict === "changes" && p.reviews.filter((r) => r.verdict === "changes").length >= MAX_CHANGE_ROUNDS) {
      review = { ...review, verdict: "escalate" };
    }
    const viaClient = review.verdict === "approve" && (await clientApprovalRequired(run));
    const footer = review.verdict === "changes" ? await portalFooterFor(run, deal) : null;
    await withDeal(runId, dealId, (d, out) => {
      const pp = d.production!;
      pp.reviews.push({ id: crypto.randomUUID().slice(0, 8), at: now().toISOString(), submission: analysis.submission!, ...review, video });
      pushEvent(out, { kind: "draft_received", dealId: d.id, detail: d.creatorName });
      if (review.verdict === "escalate") {
        pp.task = { kind: "review_content", note: review.issues.join(" ") };
        return;
      }
      if (viaClient) {
        sendToClient(pp, analysis.submission!, review.feedback, now().toISOString());
        pushEvent(out, { kind: "client_review_requested", dealId: d.id, detail: d.creatorName });
        return;
      }
      const g = gate(out.settings.autonomy.reply, out.settings, now(), scale.hour);
      const body = review.verdict === "changes" && review.issues.length && !review.feedback.includes(review.issues[0]) ? `${review.feedback}\n\n${review.issues.map((i) => `• ${i}`).join("\n")}` : review.feedback;
      d.messages.push(newMessage({ direction: "out", kind: "feedback", subject: replySubject(d), body: composeBody(body, out.settings, footer), status: g.status, sendAt: g.sendAt }));
      if (review.verdict === "approve") {
        afterApproval(pp, out.settings);
        pp.task = null;
        pushEvent(out, { kind: "content_approved", dealId: d.id, detail: d.creatorName });
      } else {
        pushEvent(out, { kind: "changes_requested", dealId: d.id, detail: d.creatorName });
      }
    });
    return true;
  }

  await withDeal(runId, dealId, (d, out) => {
    const pp = d.production!;
    if (analysis.kind === "details") {
      if (analysis.address && needsShipping(out.settings)) pp.address = analysis.address;
      if (analysis.postingDate) pp.postingDate = analysis.postingDate;
      // A visit: the time must be one we offered (the model's reading is checked in code).
      if (rewardOf(out.settings) === "visit" && !pp.contract) {
        const free = freeSlots(out.settings, out.deals, d.id);
        const slot = matchSlot(analysis.visitSlot, out.settings, undefined, free) ?? matchSlot(inbound, out.settings, undefined, free);
        if (slot) {
          pp.booking = { slot, at: now().toISOString() };
          pushEvent(out, { kind: "visit_booked", dealId: d.id, detail: d.creatorName });
        } else if (!pp.booking) {
          pp.task = { kind: "check_message", note: inbound.slice(0, 300) };
        }
      }
    } else if (analysis.kind === "contract_accepted" && pp.contract?.status === "sent") {
      pp.contract.status = "accepted";
      pushEvent(out, { kind: "contract_accepted", dealId: d.id, detail: d.creatorName });
    } else if (analysis.kind === "published" && analysis.publishedUrl && /^https?:\/\//.test(analysis.publishedUrl)) {
      pp.publishedUrl = analysis.publishedUrl;
      pp.stage = "published";
      pp.task = null;
      pushEvent(out, { kind: "published", dealId: d.id, detail: d.creatorName });
    } else if (analysis.kind === "question" && analysis.reply) {
      const g = gate(out.settings.autonomy.reply, out.settings, now(), scale.hour);
      d.messages.push(newMessage({ direction: "out", kind: "reply", subject: replySubject(d), body: composeBody(analysis.reply, out.settings, null), status: g.status, sendAt: g.sendAt }));
    } else {
      pp.task = { kind: "check_message", note: inbound.slice(0, 300) };
    }
  });
  return true;
}
