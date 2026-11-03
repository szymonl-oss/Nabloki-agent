import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as checkRoute } from "@/app/api/runs/[id]/outreach/check/route";
import { createNewRun, fillGaps } from "@/lib/agent/pipeline";
import { createSession, register, SESSION_COOKIE } from "@/lib/auth";
import { contractDeviations, decisionsFor, withEdit, type Decision } from "@/lib/decisions";
import { approveBatch } from "@/lib/decisions/batch";
import { decisionDigests, estimateMinutes } from "@/lib/decisions/digest";
import { applyAction } from "@/lib/outreach/actions";
import { defaultSettings } from "@/lib/outreach/policy";
import { startOutreach, tick } from "@/lib/outreach/runner";
import { getRun, updateRun } from "@/lib/store";

beforeEach(async () => {
  process.env.NABLOKI_DATA_DIR = await mkdtemp(path.join(tmpdir(), "nabloki-dec-"));
  process.env.NABLOKI_DEMO = "1";
  process.env.NABLOKI_DEMO_DELAY_MS = "0";
  process.env.NABLOKI_DEMO_DAY_MS = "150";
  process.env.NABLOKI_DEMO_HOUR_MS = "40";
  process.env.ADMIN_EMAIL = "boss@agency.pl";
  process.env.NABLOKI_SECRET_KEY = "test-secret-key-0123456789";
});

async function campaign(autonomy: "approve" | "auto", creators = 4) {
  const boss = await register({ email: "boss@agency.pl", password: "correct horse battery", name: "Boss", invite: null });
  const created = await createNewRun({ url: "https://lumi.pl", brief: "", locale: "pl", workspaceId: boss.workspaceId! });
  await fillGaps(created.id);
  const run = (await getRun(created.id))!;
  const ids = run.creators.filter((c) => c.name.length % 5 !== 0).slice(0, creators).map((c) => c.id);
  await startOutreach(run.id, ids, { ...defaultSettings({ brand: run.brand!, currency: "PLN", locale: "pl" }), vetoHours: 0, autonomy: { first: autonomy, followUp: autonomy, reply: autonomy } });
  await tick(run.id);
  return { boss, runId: run.id };
}

const decisions = async (runId: string) => decisionsFor((await getRun(runId))!, { locale: "pl" });

async function until(runId: string, pred: (d: Decision[]) => boolean, ms = 8000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    await tick(runId);
    if (pred(await decisions(runId))) return decisions(runId);
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error("timeout");
}

describe("decision cards", () => {
  it("a first email says what it is, where the agent got it and what each choice does", async () => {
    const { runId } = await campaign("approve");
    const [first] = await decisions(runId);
    expect(first).toMatchObject({ kind: "message", batch: "start", body: expect.stringContaining("Lumi") });
    expect(first.title).toMatch(/^Pierwszy mail: /);
    expect(first.sources.map((s) => s.label)).toEqual(expect.arrayContaining(["Post twórcy, do którego nawiązuje agent", "Skąd mamy adres e-mail", "Oferta z Twoich ustawień"]));
    expect(first.facts.map((f) => f.label).some((l) => l.startsWith("Twój limit (konta "))).toBe(true);
    const [yes, no] = first.options;
    expect(yes.effects.join(" ")).toContain("To pierwszy kontakt");
    expect(no.effects.join(" ")).toContain("zostanie zatrzymana");

    // What the card says is what happens: "don't send" on a first email stops the conversation.
    for (const a of no.actions) await applyAction(runId, a, "boss@agency.pl");
    const deal = (await getRun(runId))!.outreach!.deals.find((d) => d.id === first.dealId)!;
    expect(deal.status).toBe("stopped");
    expect(deal.messages[0].status).toBe("cancelled");
  });

  it("an edit keeps the subject, and the edited version is checked again (information only)", async () => {
    const { boss, runId } = await campaign("approve", 1);
    const [first] = await decisions(runId);
    const edited = `${first.body}\n\nDorzucimy 9 000 zł i wyłączność.`;
    const actions = withEdit(first.options[0], edited);
    expect(actions[0]).toMatchObject({ action: "edit", body: edited, subject: expect.stringContaining("Lumi") });

    const cookie = `${SESSION_COOKIE}=${await createSession(boss)}`;
    const res = await checkRoute(new Request(`http://localhost/api/runs/${runId}/outreach/check`, { method: "POST", headers: { cookie, "Content-Type": "application/json" }, body: JSON.stringify({ dealId: first.dealId, body: edited }) }), { params: Promise.resolve({ id: runId }) });
    const { flags, highlights } = await res.json();
    expect(flags.join(" ")).toMatch(/limit.*9 000 zł/);
    expect(flags.join(" ")).toContain("wyłączność");
    expect(highlights).toEqual(expect.arrayContaining(["9 000 zł", "wyłączność"]));

    // The person decides anyway: their version goes out, marked as theirs.
    for (const a of actions) await applyAction(runId, a, "boss@agency.pl");
    await tick(runId);
    const m = (await getRun(runId))!.outreach!.deals[0].messages[0];
    expect(m).toMatchObject({ status: "sent", body: edited, approvedBy: "boss@agency.pl" });
  });

  it("confirming a creator who accepted, then the agreement: each card names what follows", async () => {
    const { runId } = await campaign("auto", 6);
    const list = await until(runId, (d) => d.some((x) => x.kind === "agreement"));
    const agreement = list.find((x) => x.kind === "agreement")!;
    expect(agreement.options.map((o) => o.id)).toEqual(["agree", "send", "close"]);
    expect(agreement.sources[0].label).toBe("Twórca napisał");
    expect(agreement.options[0].effects.join(" ")).toContain("Umowa poczeka na Twoją akceptację");
    for (const a of agreement.options[0].actions) await applyAction(runId, a, "boss@agency.pl");
    expect((await getRun(runId))!.outreach!.deals.find((d) => d.id === agreement.dealId)!.status).toBe("agreed");

    const withContract = await until(runId, (d) => d.some((x) => x.kind === "contract" && x.dealId === agreement.dealId));
    const contract = withContract.find((x) => x.kind === "contract")!;
    expect(contract.flags).toEqual([]);
    expect(contract.batch).toBe("contracts");
    expect(contract.facts.find((f) => f.label === "Względem szablonu")!.value).toContain("bez zmian");
    expect(contract.options[0].effects.join(" ")).toContain("AKCEPTUJĘ");

    // A changed clause is pointed out and the agreement leaves the "unchanged" pack.
    await updateRun(runId, (r) => {
      const p = r.outreach!.deals.find((d) => d.id === agreement.dealId)!.production!;
      p.contract!.text = p.contract!.text.replace("przez 6 miesięcy", "bezterminowo");
    });
    const changed = (await decisions(runId)).find((x) => x.kind === "contract")!;
    expect(changed.batch).toBeNull();
    expect(changed.flags.join(" ")).toContain("Zmieniony fragment szablonu");
  }, 20000);

  it("finds changed template text", () => {
    expect(contractDeviations("Strony: {{brand}} oraz {{creator}}.\nTwórca udziela prawa na 6 miesięcy.", "Strony: Lumi oraz Ola.\nTwórca udziela prawa na 6 miesięcy.")).toEqual([]);
    expect(contractDeviations("Twórca udziela prawa na 6 miesięcy.", "Twórca udziela prawa bezterminowo.")).toEqual(["Twórca udziela prawa na 6 miesięcy."]);
  });
});

describe("packs", () => {
  it("new campaigns ask before every message", () => {
    expect(defaultSettings({ brand: { name: "Lumi" } as never, currency: "PLN", locale: "pl" }).autonomy).toEqual({ first: "approve", followUp: "approve", reply: "approve" });
  });

  it("approve only the checked items, each recorded with the person and the pack", async () => {
    const { runId } = await campaign("approve", 3);
    const firsts = (await decisions(runId)).filter((d) => d.batch === "start");
    expect(firsts).toHaveLength(3);
    const [a, b, unchecked] = firsts;
    const result = await approveBatch(runId, "start", [a.key, b.key], "boss@agency.pl");
    expect(result).toMatchObject({ done: [a.key, b.key], skipped: [] });

    const run = (await getRun(runId))!;
    const status = (d: Decision) => run.outreach!.deals.find((x) => x.id === d.dealId)!.messages[0].status;
    expect([a, b].map(status)).toEqual(["scheduled", "scheduled"]);
    expect(status(unchecked)).toBe("awaiting_approval");
    expect(run.outreach!.events.filter((e) => e.kind === "person_action" && e.batch === "start" && e.by === "boss@agency.pl")).toHaveLength(2);
  });

  it("never takes what must be decided one by one, or what changed meanwhile", async () => {
    const { runId } = await campaign("approve", 2);
    const [a, b] = await decisions(runId);
    // The check held one message: it leaves the pack.
    await updateRun(runId, (r) => {
      r.outreach!.deals.find((d) => d.id === b.dealId)!.messages[0].heldFor = ["Kwota ponad Twój limit: 9 000 zł"];
    });
    const fresh = await decisions(runId);
    expect(fresh.find((d) => d.key === b.key)!.batch).toBeNull();
    // A forged request with a held message, an unknown key and a key from another pack.
    const result = await approveBatch(runId, "start", [b.key, "msg:nope", a.key], "boss@agency.pl");
    expect(result).toMatchObject({ done: [a.key], skipped: [b.key, "msg:nope"] });
    expect(await approveBatch(runId, "contracts", [a.key], "boss@agency.pl")).toMatchObject({ done: [], skipped: [a.key] });
  });
});

describe("work done before a decision", () => {
  it("a first email comes with the creator's dossier; competitor posts are spotted when checking profiles", async () => {
    const { runId } = await campaign("approve", 1);
    const [first] = await decisions(runId);
    const labels = first.facts.map((f) => f.label);
    expect(labels).toEqual(expect.arrayContaining(["Dopasowanie (ocena agenta)", "Skąd liczby"]));
    expect(first.sources[0].label).toBe("Dlaczego pasuje (ocena agenta)");

    const { competitorPosts } = await import("@/lib/agent/verify");
    const posts = [{ caption: "Testuję nowy krem od Bielenda #reklama", mentions: [], date: "2026-10-12T10:00:00Z" }, { caption: "Rutyna", mentions: ["@cerave_polska"], date: null }];
    expect(competitorPosts(posts, ["Bielenda", "CeraVe Polska", "X"], "instagram", true)).toEqual(["instagram: niedawny post z marką konkurencji Bielenda (12.10.2026)", "instagram: niedawny post z marką konkurencji CeraVe Polska"]);
  });

  it("a fee above the limit comes with ready answers computed from the numbers", async () => {
    const { runId } = await campaign("auto", 6);
    const list = await until(runId, (d) => d.some((x) => x.kind === "escalation" && x.title.includes("Stawka powyżej limitu")));
    const esc = list.find((x) => x.title.includes("Stawka powyżej limitu"))!;
    const run = (await getRun(runId))!;
    const deal = run.outreach!.deals.find((d) => d.id === esc.dealId)!;
    const limit = run.outreach!.settings.rateLimits[deal.tier];
    expect(esc.options.map((o) => o.id)).toEqual(["send", "send_agree", "counter", "mix", "accept", "close"]);
    const counter = esc.options.find((o) => o.id === "counter")!;
    expect(counter.edit!.initial).toContain(limit.toLocaleString("pl-PL").replace(/\s/g, " ").slice(0, 1));
    expect(counter.effects[0]).toMatch(/kontrofertę/);
    const accept = esc.options.find((o) => o.id === "accept")!;
    expect(accept.effects[0]).toContain("ponad Twój limit");
    // Choosing a variant sends exactly its text.
    for (const a of counter.actions) await applyAction(runId, a, "boss@agency.pl");
    const after = (await getRun(runId))!.outreach!.deals.find((d) => d.id === esc.dealId)!;
    expect(after.messages.at(-1)!.body).toContain("Nasz budżet na tę współpracę");
    expect(after.status).toBe("replied");
  }, 20000);

  it("prepares a replacement when a conversation ends; never someone opted out; a refusal isn't repeated", async () => {
    const { runId } = await campaign("approve", 2);
    const run = (await getRun(runId))!;
    const [d1, d2] = run.outreach!.deals;
    const free = run.creators.filter((c) => !run.outreach!.deals.some((d) => d.creatorId === c.id));
    // The best candidate opted out in another campaign of this brand: it must be skipped.
    const best = free.filter((c) => c.tier === d1.tier).sort((a, b) => b.fitScore - a.fitScore)[0];
    await updateRun(runId, (r) => {
      r.outreach!.deals.find((d) => d.id === d1.id)!.status = "declined";
    });
    const other = await createNewRun({ url: "https://lumi.pl", brief: "", locale: "pl", workspaceId: run.workspaceId });
    await updateRun(other.id, (r) => {
      r.outreach = { ...run.outreach!, deals: [{ ...d2, id: "x1", creatorName: best.name, creatorId: "c-x", status: "opted_out" }], replacements: [] };
    });
    await tick(runId);
    const rep = (await decisions(runId)).find((d) => d.kind === "replacement")!;
    expect(rep).toBeTruthy();
    expect(rep.title).not.toContain(best.name);
    expect(rep.batch).toBe("start");
    expect(rep.options[0].effects[0]).toContain("pierwszy mail");

    // "No, thanks": not proposed again for that conversation.
    for (const a of rep.options.find((o) => o.id === "reject")!.actions) await applyAction(runId, a, "boss@agency.pl");
    await tick(runId);
    expect((await decisions(runId)).some((d) => d.kind === "replacement")).toBe(false);

    // Another ended conversation: accepting adds the creator to the conversations.
    await updateRun(runId, (r) => {
      r.outreach!.deals.find((d) => d.id === d2.id)!.status = "no_response";
    });
    await tick(runId);
    const next = (await decisions(runId)).find((d) => d.kind === "replacement")!;
    const before = (await getRun(runId))!.outreach!.deals.length;
    for (const a of next.options[0].actions) await applyAction(runId, a, "boss@agency.pl");
    expect((await getRun(runId))!.outreach!.deals.length).toBe(before + 1);
  });

  it("asks before searching for new creators when the plan runs out", async () => {
    const { runId } = await campaign("approve", 1);
    await updateRun(runId, (r) => {
      for (const c of r.creators) if (!r.outreach!.deals.some((d) => d.creatorId === c.id)) c.archived = true;
      r.outreach!.deals[0].status = "declined";
    });
    await tick(runId);
    const more = (await decisions(runId)).find((d) => d.kind === "more_creators")!;
    expect(more.options.map((o) => o.id)).toEqual(["approve", "dismiss"]);
    for (const a of more.options[1].actions) await applyAction(runId, a, "boss@agency.pl");
    expect((await decisions(runId)).some((d) => d.kind === "more_creators")).toBe(false);
  });

  it("remembers a person's answer and the agent uses it for the same question (still for approval)", async () => {
    const { runId } = await campaign("approve", 2);
    const run = (await getRun(runId))!;
    const [d1, d2] = run.outreach!.deals;
    const ask = (dealId: string) =>
      updateRun(runId, (r) => {
        const d = r.outreach!.deals.find((x) => x.id === dealId)!;
        d.status = "contacted";
        d.messages.forEach((m) => m.status === "awaiting_approval" && (m.status = "sent"));
      });
    await ask(d1.id);
    await ask(d2.id);
    // Real mail path with the demo agent: the creator's email arrives through the mailbox.
    await updateRun(runId, (r) => (r.demo = false));
    const { demoOutreachEngine } = await import("@/lib/outreach/engine");
    const { setMailerForTests, setOutreachEngineForTests } = await import("@/lib/outreach/runner");
    let inbox: { from: string; text: string }[] = [];
    setOutreachEngineForTests(demoOutreachEngine);
    setMailerForTests({
      send: async () => ({ messageId: `<s-${Math.random()}@x>` }),
      fetch: async () => inbox.splice(0).map((m, i) => ({ ...m, subject: "Re: Współpraca", messageId: `<in-${Date.now()}-${i}@x>`, inReplyTo: null, references: [], date: new Date().toISOString() })),
    } as never);
    const readRepliesForTests = async (_: string, dealId: string, text: string) => {
      const email = (await getRun(runId))!.outreach!.deals.find((d) => d.id === dealId)!.email!;
      inbox = [{ from: email, text }];
      await tick(runId);
    };
    await readRepliesForTests(runId, d1.id, "Hej! Czy wysyłka produktów jest też za granicę, do Niemiec?");
    const esc = (await decisions(runId)).find((d) => d.kind === "escalation" && d.dealId === d1.id)!;
    expect(esc.canRemember).toBe(true);
    const answer = "Tak, wysyłamy też do Niemiec, kurierem w 3 dni.";
    await applyAction(runId, { action: "resolve", dealId: d1.id, decision: "send", body: answer, remember: true }, "boss@agency.pl");
    expect((await getRun(runId))!.outreach!.settings.faq).toEqual([{ q: expect.stringContaining("Niemiec"), a: answer }]);

    await readRepliesForTests(runId, d2.id, "Cześć, czy wysyłka produktów może być za granicę? Mieszkam w Niemczech.");
    const reply = (await getRun(runId))!.outreach!.deals.find((d) => d.id === d2.id)!.messages.at(-1)!;
    expect(reply).toMatchObject({ kind: "reply", status: "awaiting_approval" });
    expect(reply.body).toContain(answer);
    setMailerForTests(null);
    setOutreachEngineForTests(null);
  });
});

describe("what next", () => {
  it("once every published collaboration is rated: a summary from the report's numbers, until read", async () => {
    const { runId } = await campaign("approve", 2);
    const results = (label: string, views: number) => ({ publishedAt: "", snapshots: [{ at: "", source: "creator", views, likes: null, comments: null, orders: null, revenue: null, currency: "PLN" }], checkpointsDone: [], statsRequestedAt: null, invoice: { status: "paid", amount: 1000, currency: "PLN" }, rating: { score: 80, label, reasons: [] }, nextOfferDrafted: false });
    await updateRun(runId, (r) => {
      const [a, b] = r.outreach!.deals;
      for (const [d, label, views] of [[a, "ambassador", 100_000], [b, "no_repeat", 5_000]] as const) {
        d.status = "agreed";
        d.agreedRate = { amount: 1000, currency: "PLN" };
        d.production = { publishedUrl: "https://instagram.com/p/x", results: results(label, views), reviews: [], task: null } as never;
      }
    });
    const next = (await decisions(runId)).find((d) => d.kind === "next_steps")!;
    const [a, b] = (await getRun(runId))!.outreach!.deals;
    expect(next.body).toContain(`Zaproś do stałej współpracy: ${a.creatorName}`);
    expect(next.body).toContain(`Nie wracać do: ${b.creatorName}`);
    expect(next.facts.find((f) => f.label === "Najtańsze 1000 wyświetleń")!.value).toContain(a.creatorName);
    for (const x of next.options[0].actions) await applyAction(runId, x, "boss@agency.pl");
    expect((await decisions(runId)).some((d) => d.kind === "next_steps")).toBe(false);
  });
});

describe("learning from edits", () => {
  it("an edit becomes a style note the agent follows; unedited variants teach nothing", async () => {
    const { demoStyleNote, styleContext } = await import("@/lib/outreach/engine");
    expect(demoStyleNote("Hej Ola! 🎉 Mamy dla Ciebie świetną propozycję współpracy na jesień.", "Hej Ola! Mamy dla Ciebie świetną propozycję współpracy na jesień.", "pl")).toBe("Bez emoji");
    expect(demoStyleNote("Hej Ola, mamy propozycję.", "Dzień dobry Pani Olu, mamy propozycję.", "pl")).toBe("Powitanie: „Dzień dobry”");
    expect(demoStyleNote("Ten sam tekst.", "Ten sam tekst!", "pl")).toBeNull();

    const { runId } = await campaign("approve", 1);
    const [first] = await decisions(runId);
    const edited = first.body!.replace(/^Cześć/, "Dzień dobry");
    for (const a of withEdit(first.options[0], edited)) await applyAction(runId, a, "boss@agency.pl");
    let run = (await getRun(runId))!;
    expect(run.outreach!.edits).toHaveLength(1);
    expect(run.outreach!.deals[0].messages[0].edited).toBe(true);
    await tick(runId);
    run = (await getRun(runId))!;
    expect(run.outreach!.settings.styleNotes).toEqual(["Powitanie: „Dzień dobry”"]);
    expect(run.outreach!.edits![0].learned).toBe(true);
    expect(styleContext(run.outreach!.settings)).toContain("Powitanie");
  });

  it("choosing a ready variant as is isn't an edit", async () => {
    const { runId } = await campaign("auto", 6);
    const list = await until(runId, (d) => d.some((x) => x.title.includes("Stawka powyżej limitu")));
    const esc = list.find((x) => x.title.includes("Stawka powyżej limitu"))!;
    for (const a of esc.options.find((o) => o.id === "counter")!.actions) await applyAction(runId, a, "boss@agency.pl");
    const run = (await getRun(runId))!;
    expect(run.outreach!.edits ?? []).toEqual([]);
    expect(run.outreach!.deals.find((d) => d.id === esc.dealId)!.messages.at(-1)!.edited).toBeUndefined();
  }, 20000);
});

describe("when people hear about decisions", () => {
  const sent: string[] = [];
  beforeEach(() => {
    sent.length = 0;
    process.env.SLACK_WEBHOOK_URL = "https://hooks.example.com/x";
    vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => {
      sent.push(JSON.parse(init.body).text);
      return new Response("ok");
    });
  });
  afterEach(() => {
    delete process.env.SLACK_WEBHOOK_URL;
    vi.unstubAllGlobals();
  });

  it("routine decisions wait for one morning review with a time estimate; nothing before 7:00, once a day", async () => {
    const { boss, runId } = await campaign("approve", 3);
    // The review follows the account's own time zone.
    const { updateWorkspace } = await import("@/lib/workspace");
    await updateWorkspace(boss.workspaceId!, { timeZone: "Europe/Warsaw" });
    expect(sent).toEqual([]);
    await decisionDigests(new Date("2026-11-03T06:30:00+01:00"));
    expect(sent).toEqual([]);
    await decisionDigests(new Date("2026-11-03T07:15:00+01:00"));
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatch(/poranny przegląd .*3 spraw, ok\. \d+ min/);
    expect(sent[0]).toContain("Pakiet „Start rozmów”: 3");
    await decisionDigests(new Date("2026-11-03T12:00:00+01:00"));
    expect(sent).toHaveLength(1);
    // Announced in the review: the next passes don't repeat them.
    await tick(runId);
    expect(sent).toHaveLength(1);
    expect(estimateMinutes(await decisions(runId))).toBeGreaterThanOrEqual(1);
  });

  it("what blocks a creator is announced right away; anything waiting over a day gets one reminder", async () => {
    const { runId } = await campaign("auto", 6);
    await until(runId, (d) => d.some((x) => x.kind === "agreement"));
    const announced = sent.filter((t) => t.includes("zgadza się"));
    expect(announced.length).toBeGreaterThanOrEqual(1);
    const before = sent.length;
    await updateRun(runId, (r) => {
      for (const d of r.outreach!.deals) for (const m of d.messages) if (m.status === "received") m.sentAt = new Date(Date.now() - 3 * 86_400_000).toISOString();
    });
    process.env.NABLOKI_DEMO_DAY_MS = "86400000";
    await tick(runId);
    const reminders = sent.slice(before).filter((t) => t.includes("czeka ponad dobę"));
    expect(reminders).toHaveLength(1);
    await tick(runId);
    expect(sent.slice(before).filter((t) => t.includes("czeka ponad dobę"))).toHaveLength(1);
  }, 20000);
});

describe("simple and quick", () => {
  it("every decision has one sentence first and a recommended option", async () => {
    const { runId } = await campaign("approve", 2);
    const { mainOption } = await import("@/lib/decisions");
    for (const d of await decisions(runId)) {
      expect(d.summary.length).toBeGreaterThan(10);
      expect(mainOption(d)?.id).toBe("approve");
    }
    expect((await decisions(runId))[0].summary).toMatch(/^Pierwszy mail do /);
  });

  it("undo: a person's message waits a few seconds; undo puts everything back; once sent it's too late", async () => {
    process.env.NABLOKI_UNDO_MS = "10000";
    try {
      const { undoDecision, rememberForUndo } = await import("@/lib/outreach/actions");
      const { runId } = await campaign("approve", 1);
      const run = (await getRun(runId))!;
      const deal = run.outreach!.deals[0];
      const token = (await rememberForUndo(run, [deal.id], "boss@agency.pl"))!;
      await applyAction(runId, { action: "approve", messageId: deal.messages[0].id }, "boss@agency.pl");
      let m = (await getRun(runId))!.outreach!.deals[0].messages[0];
      expect(m.status).toBe("scheduled");
      expect(Date.parse(m.sendAt!)).toBeGreaterThan(Date.now() + 8000);
      await tick(runId);
      expect((await getRun(runId))!.outreach!.deals[0].messages[0].status).toBe("scheduled");

      // Someone else can't undo it; the person who decided can.
      await expect(undoDecision(runId, token, "other@agency.pl")).rejects.toThrow("not_found");
      expect(await undoDecision(runId, token, "boss@agency.pl")).toEqual({ restored: 1, tooLate: 0 });
      m = (await getRun(runId))!.outreach!.deals[0].messages[0];
      expect(m.status).toBe("awaiting_approval");
      expect(m.approvedBy).toBeUndefined();

      // Once the email went out, undo doesn't pretend otherwise.
      const again = (await rememberForUndo((await getRun(runId))!, [deal.id], "boss@agency.pl"))!;
      await applyAction(runId, { action: "approve", messageId: m.id }, "boss@agency.pl");
      await updateRun(runId, (r) => (r.outreach!.deals[0].messages[0].sendAt = new Date(Date.now() - 1000).toISOString()));
      await tick(runId);
      expect((await getRun(runId))!.outreach!.deals[0].messages[0].status).toBe("sent");
      expect(await undoDecision(runId, again, "boss@agency.pl")).toEqual({ restored: 0, tooLate: 1 });
    } finally {
      process.env.NABLOKI_UNDO_MS = "0";
    }
  });
});

describe("fewer decisions at the source", () => {
  it("4 of 5 same choices make that option the recommended one, saying so; a reset removes it", async () => {
    const { usualChoice } = await import("@/lib/decisions/usual");
    const { recordChoice, habitsFor, resetHabit } = await import("@/lib/decisions/habits");
    const { boss, runId } = await campaign("approve", 1);
    const ws = boss.workspaceId!;
    for (const o of ["cancel", "cancel", "approve", "cancel"]) await recordChoice(ws, "message:first", "Pierwszy mail", o, o === "cancel" ? "Nie wysyłaj" : "Zatwierdź i wyślij");
    expect(usualChoice((await habitsFor(ws))["message:first"])).toBeNull(); // 3 of 4
    await recordChoice(ws, "message:first", "Pierwszy mail", "cancel", "Nie wysyłaj");
    expect(usualChoice((await habitsFor(ws))["message:first"])).toMatchObject({ option: "cancel", n: 4, of: 5 });

    const [first] = decisionsFor((await getRun(runId))!, { locale: "pl", habits: await habitsFor(ws) });
    expect(first.recommendation).toMatchObject({ option: "cancel", text: expect.stringContaining("Zwykle wybierasz: Nie wysyłaj (4 z 5)") });
    await resetHabit(ws, "message:first");
    expect((await decisions(runId))[0].recommendation?.option ?? "approve").toBe("approve");
  });

  it("proposes raising a limit the person keeps exceeding; applying takes a click, dismissing keeps it away", async () => {
    const { runId } = await campaign("approve", 4);
    const limit = (await getRun(runId))!.outreach!.settings.rateLimits;
    await updateRun(runId, (r) => {
      const deals = r.outreach!.deals.slice(0, 3);
      deals.forEach((d, i) => Object.assign(d, { tier: "micro", status: "agreed", agreedRate: { amount: limit.micro + 500 + i * 100, currency: "PLN" } }));
    });
    const prop = (await decisions(runId)).find((d) => d.kind === "settings_proposal")!;
    expect(prop.summary).toContain("3 razy");
    expect((await getRun(runId))!.outreach!.settings.rateLimits.micro).toBe(limit.micro);
    for (const a of prop.options[0].actions) await applyAction(runId, a, "boss@agency.pl");
    expect((await getRun(runId))!.outreach!.settings.rateLimits.micro).toBe(Math.ceil((limit.micro + 600) / 50) * 50);
    expect((await decisions(runId)).some((d) => d.kind === "settings_proposal")).toBe(false);

    // A raised limit that's still exceeded can come back, until it's dismissed.
    await updateRun(runId, (r) => r.outreach!.deals.slice(0, 3).forEach((d) => (d.agreedRate!.amount += 2000)));
    const again = (await decisions(runId)).find((d) => d.kind === "settings_proposal")!;
    for (const a of again.options[1].actions) await applyAction(runId, a, "boss@agency.pl");
    expect((await decisions(runId)).some((d) => d.key === again.key)).toBe(false);
  });

  it("campaign facts go to the agent; a minimum fit keeps low-fit creators out of replacements", async () => {
    const { faqContext } = await import("@/lib/outreach/engine");
    const { pickReplacement } = await import("@/lib/outreach/replacements");
    const s = { ...defaultSettings({ brand: { name: "Lumi" } as never, currency: "PLN", locale: "pl" }), facts: { when: "publikacja 10–20 listopada", where: "lumi.pl/kampania" } };
    expect(faqContext(s)).toContain("Dates and deadlines: publikacja 10–20 listopada");
    expect(faqContext(s)).toContain("escalate instead of guessing");

    const { runId } = await campaign("approve", 1);
    const run = (await getRun(runId))!;
    const deal = run.outreach!.deals[0];
    run.outreach!.settings.minFit = 101;
    expect(pickReplacement(run, deal, null)).toBeNull();
    run.outreach!.settings.minFit = 0;
    expect(pickReplacement(run, deal, null)).not.toBeNull();
  });
});
