import { describe, expect, it } from "vitest";
import { decideReply, defaultSettings, followUpDueAt, gate, isOptOut, legalFooter } from "@/lib/outreach/policy";
import type { Deal, ReplyAnalysis } from "@/lib/outreach/schemas";

const brand = { name: "Lumi", market: { country: "PL", language: "pl" } } as never;
const settings = { ...defaultSettings({ brand, currency: "PLN", locale: "pl" }), rateLimits: { nano: 500, micro: 3000, mid: 8000, macro: 20000 } };

const analysis = (over: Partial<ReplyAnalysis> = {}): ReplyAnalysis => ({
  classification: "question",
  summary: "s",
  proposedRate: null,
  action: "reply",
  reply: "Thanks!",
  escalationReason: null,
  recommendation: null,
  ...over,
});

const decide = (a: ReplyAnalysis, text = "hello") => decideReply({ analysis: a, inboundText: text, tier: "micro", settings, locale: "pl" });

describe("gate", () => {
  const now = new Date("2026-01-01T10:00:00Z");
  it("maps autonomy to message status", () => {
    expect(gate("approve", settings, now)).toEqual({ status: "awaiting_approval", sendAt: null });
    expect(gate("auto", settings, now)).toEqual({ status: "scheduled", sendAt: now.toISOString() });
    expect(gate("veto", { ...settings, vetoHours: 2 }, now).sendAt).toBe("2026-01-01T12:00:00.000Z");
  });
});

describe("opt-out", () => {
  it("detects opt-outs in the reply itself", () => {
    expect(isOptOut("STOP")).toBe(true);
    expect(isOptOut("Proszę mnie wypisać")).toBe(true);
    expect(isOptOut("please unsubscribe me")).toBe(true);
  });
  it("ignores the quoted footer and normal replies", () => {
    expect(isOptOut("Brzmi super!\n\n> Jeśli nie chcesz więcej wiadomości, odpisz „STOP”")).toBe(false);
    expect(isOptOut("Sounds great!\nOn Mon, Kate wrote:\nreply STOP to unsubscribe")).toBe(false);
    expect(isOptOut("Nie, dziękuję")).toBe(false);
  });
  it("overrides whatever the model said", () => {
    expect(decide(analysis({ classification: "interested" }), "STOP").status).toBe("opted_out");
  });
});

describe("decideReply", () => {
  it("escalates fees above the tier limit, with the model's draft as a suggestion", () => {
    const d = decide(analysis({ classification: "accepted", proposedRate: { amount: 5000, currency: "PLN" }, reply: "OK!" }));
    expect(d.status).toBe("needs_you");
    expect(d.sendReply).toBe(false);
    expect(d.escalation?.reason).toBe("rate_above_limit");
    expect(d.escalation?.suggestedReply).toBe("OK!");
  });
  it("never agrees on its own: within the limit it drafts the confirmation for a person", () => {
    const d = decide(analysis({ classification: "accepted", proposedRate: { amount: 2500, currency: "pln" }, reply: "Super, wysyłamy umowę." }));
    expect(d).toMatchObject({ status: "needs_you", sendReply: false, agreedRate: null, proposedRate: { amount: 2500 } });
    expect(d.escalation).toMatchObject({ reason: "agreement", suggestedReply: "Super, wysyłamy umowę." });
  });
  it("reads fees from the creator's own words when the model misses them", () => {
    // The model saw a question and no fee; the email asks 4 500 zł (limit 3000).
    const d = decide(analysis(), "Hej, chętnie! Moja stawka to 4 500 zł za rolkę.");
    expect(d).toMatchObject({ status: "needs_you", sendReply: false, proposedRate: { amount: 4500, currency: "PLN" } });
    expect(d.escalation?.reason).toBe("rate_above_limit");
    expect(decide(analysis({ proposedRate: { amount: 2000, currency: "PLN" } }), "Biorę 5 tys. zł").escalation?.reason).toBe("rate_above_limit");
    expect(decide(analysis(), "Za post biorę €900").escalation?.reason).toBe("currency_mismatch");
    // Fees within the limit and amounts in the quoted thread don't stop the conversation.
    expect(decide(analysis(), "Moja stawka to 2 500 zł").status).toBe("replied");
    expect(decide(analysis(), "Ok!\n> Nasz budżet to 9000 zł").status).toBe("replied");
  });
  it("escalates another currency", () => {
    expect(decide(analysis({ proposedRate: { amount: 100, currency: "EUR" } })).escalation?.reason).toBe("currency_mismatch");
  });
  it("escalates when the model is unsure or has no reply", () => {
    expect(decide(analysis({ action: "escalate" })).status).toBe("needs_you");
    expect(decide(analysis({ reply: null })).status).toBe("needs_you");
  });
  it("closes declines and keeps waiting on out-of-office", () => {
    expect(decide(analysis({ classification: "declined" })).status).toBe("declined");
    expect(decide(analysis({ classification: "out_of_office" })).status).toBe("contacted");
  });
  it("answers questions", () => {
    expect(decide(analysis())).toMatchObject({ status: "replied", sendReply: true });
  });
});

describe("follow-ups", () => {
  const base: Deal = {
    id: "d", creatorId: "c", campaignId: "k", creatorName: "A", tier: "micro", language: "pl", email: "a@b.pl", emailSource: "https://b.pl",
    status: "contacted", followUpsSent: 0, lastOutboundAt: "2026-01-01T00:00:00Z", lastClassification: null, proposedRate: null, agreedRate: null, escalation: null,
    messages: [{ id: "m", direction: "out", kind: "first", subject: "s", body: "b", createdAt: "", sendAt: null, sentAt: "2026-01-01T00:00:00Z", status: "sent", messageId: "x", error: null }],
  };
  it("is due N days after the first email", () => {
    expect(followUpDueAt(base, settings)?.toISOString()).toBe("2026-01-04T00:00:00.000Z");
    expect(followUpDueAt({ ...base, followUpsSent: 1 }, settings)?.toISOString()).toBe("2026-01-08T00:00:00.000Z");
  });
  it("stops after a reply or the maximum", () => {
    expect(followUpDueAt({ ...base, followUpsSent: 2 }, settings)).toBeNull();
    const replied = { ...base, messages: [...base.messages, { ...base.messages[0], id: "i", direction: "in" as const }] };
    expect(followUpDueAt(replied, settings)).toBeNull();
  });
});

describe("legal footer", () => {
  it("names where the address was found and how to opt out", () => {
    expect(legalFooter("pl", "https://www.ola.pl/kontakt")).toContain("ola.pl");
    expect(legalFooter("pl", null)).toContain("STOP");
    expect(legalFooter("en", null)).toContain("STOP");
  });
});
