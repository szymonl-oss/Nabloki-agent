import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), after: () => {} }));

const { POST: runsRoute } = await import("@/app/api/runs/route");
const { POST: answerRoute } = await import("@/app/api/runs/[id]/answer/route");
const { createNewRun, fillGaps } = await import("@/lib/agent/pipeline");
const { register, createSession, SESSION_COOKIE } = await import("@/lib/auth");
const { answerChoice } = await import("@/lib/chat/answer");
const { handleChat, chatMessage } = await import("@/lib/chat/handle");
const { kickoffQuestions, kickoffSettings, recommendedFor } = await import("@/lib/kickoff");
const { defaultSettings } = await import("@/lib/outreach/policy");
const { getRun, updateRun } = await import("@/lib/store");
const { listClients } = await import("@/lib/workspace");
import type { ChoiceCard } from "@/lib/chat/schemas";

beforeEach(async () => {
  process.env.NABLOKI_DATA_DIR = await mkdtemp(path.join(tmpdir(), "nabloki-kickoff-"));
  process.env.NABLOKI_DEMO = "1";
  process.env.NABLOKI_DEMO_DELAY_MS = "0";
  process.env.ADMIN_EMAIL = "boss@firma.pl";
});

const ids = (q: ChoiceCard[]) => q.map((x) => x.id);

describe("the starting questions: only what the brief doesn't say", () => {
  it("asks about budget, reward and goal, and skips what's already written", () => {
    expect(ids(kickoffQuestions("Krem z filtrem, Instagram i TikTok, mikrotwórcy", "PLN", "pl"))).toEqual(["budget", "reward", "goal"]);
    expect(ids(kickoffQuestions("Krem z filtrem, budżet 5000 zł, wyślemy paczki, liczy się sprzedaż", "PLN", "pl"))).toEqual([]);
    expect(ids(kickoffQuestions("Kolacja dla twórców, zależy nam na rezerwacjach", "PLN", "pl"))).toEqual(["budget"]);
  });

  it("budget ranges in the campaign's currency", () => {
    const [pln] = kickoffQuestions("x", "PLN", "pl");
    expect(pln.options.map((o) => o.label)).toEqual(["do 2 tys. zł", "2–5 tys. zł", "5–15 tys. zł", "ponad 15 tys. zł"]);
    const [eur] = kickoffQuestions("x", "EUR", "en");
    expect(eur.options[0].label).toBe("up to 500 EUR");
  });

  it("highlights the agent's guess once the brand is known", () => {
    const reward = kickoffQuestions("x", "PLN", "pl").find((q) => q.id === "reward")!;
    expect(recommendedFor(reward, null)).toBeNull();
    expect(recommendedFor(reward, { businessType: "local_service" })).toBe("visit");
    expect(recommendedFor(kickoffQuestions("x", "PLN", "pl").find((q) => q.id === "goal")!, { businessType: "digital" })).toBe("signups");
  });

  it("the answers become the conversation settings", () => {
    const kick = kickoffSettings({ kickoff: { answers: { budget: { option: "max:5000", text: "2–5 tys. zł" }, reward: { option: "visit", text: "Wizyta" }, goal: { option: "signups", text: "Zapisy" } } } });
    expect(kick).toEqual({ budget: { amount: 5000, currency: null }, reward: "visit", goal: "signups" });
    expect(kickoffSettings({ kickoff: { answers: { budget: { option: null, text: "8 tys. zł" } } } }).budget).toEqual({ amount: 8000, currency: "PLN" });
    expect(kickoffSettings({ kickoff: { answers: { reward: { option: null, text: "", skipped: true } } } })).toEqual({});
    const s = defaultSettings({ brand: { name: "X", businessType: "physical_product", market: { country: "PL", language: "pl" } } as never, currency: "PLN", locale: "pl", budget: kick.budget, creators: 5, reward: kick.reward, goal: kick.goal });
    expect(s).toMatchObject({ reward: "visit", goal: "signups", offer: "gifting" });
  });
});

async function promptRun(brief: string) {
  const boss = await register({ email: "boss@firma.pl", password: "correct horse battery", name: "Boss", invite: null });
  const cookie = `${SESSION_COOKIE}=${await createSession(boss)}`;
  await (await import("@/lib/workspace")).createClient({ workspaceId: boss.workspaceId!, name: "Lumi", url: "https://lumi.pl" });
  const client = (await listClients(boss.workspaceId!))[0];
  const res = await runsRoute(new Request("http://localhost/api/runs", { method: "POST", headers: { cookie, "Content-Type": "application/json" }, body: JSON.stringify({ clientId: client.id, brief, locale: "pl", fromPrompt: true }) }));
  const { id } = await res.json();
  return { id, cookie };
}

describe("answering in the chat", () => {
  it("the first reply carries the questions; a click is saved, guides the plan and needs no AI", async () => {
    const { id, cookie } = await promptRun("Krem z filtrem na Instagramie, mikrotwórcy");
    let run = (await getRun(id))!;
    const msg = run.chat!.at(-1)!;
    expect(msg.text).toMatch(/3 szybkie pytania/);
    expect(msg.cards!.map((c) => (c as ChoiceCard).id)).toEqual(["budget", "reward", "goal"]);

    const post = (body: object) => answerRoute(new Request(`http://localhost/api/runs/${id}/answer`, { method: "POST", headers: { cookie, "Content-Type": "application/json" }, body: JSON.stringify(body) }), { params: Promise.resolve({ id }) });
    expect((await post({ messageId: msg.id, cardId: "reward", options: ["visit"] })).status).toBe(200);
    expect((await post({ messageId: msg.id, cardId: "budget", options: [], other: "8 tys. zł" })).status).toBe(200);
    expect((await post({ messageId: msg.id, cardId: "goal", options: [], skip: true })).status).toBe(200);
    expect((await post({ messageId: msg.id, cardId: "nope", options: ["x"] })).status).toBe(404);
    expect((await answerRoute(new Request(`http://localhost/api/runs/${id}/answer`, { method: "POST", body: "{}" }), { params: Promise.resolve({ id }) })).status).toBe(401);

    run = (await getRun(id))!;
    expect(run.guidance.map((g) => g.text)).toEqual(expect.arrayContaining(["Twórca dostaje: Wizyta (np. kolacja, zabieg, nocleg)", "Budżet na całą kampanię: 8 tys. zł"]));
    expect(kickoffSettings(run)).toEqual({ budget: { amount: 8000, currency: "PLN" }, reward: "visit" });
    expect((run.chat!.at(-1)!.cards as ChoiceCard[]).map((c) => c.answered)).toEqual(["8 tys. zł", "Wizyta (np. kolacja, zabieg, nocleg)", "Pominięte: agent ustawi sam"]);
  });

  it("after the plan, the proposed campaigns are in the chat to tick; picks are the same 👍 as in the preview", async () => {
    const { id } = await promptRun("Krem z filtrem, budżet 5000 zł, paczki, sprzedaż");
    await fillGaps(id);
    let run = (await getRun(id))!;
    const msg = run.chat!.at(-1)!;
    const card = msg.cards![0] as ChoiceCard;
    expect(msg.text).toMatch(/Na bazie Twojej marki proponuję \d kampanie/);
    expect(card).toMatchObject({ target: "campaigns", multi: true, recommended: run.campaigns[0].id });
    expect(card.options.map((o) => o.id)).toEqual([...run.campaigns.map((c) => c.id), "all", "none"]);

    await answerChoice(id, { messageId: msg.id, cardId: card.id, options: [run.campaigns[0].id, run.campaigns[2].id] });
    run = (await getRun(id))!;
    expect(run.campaigns.filter((c) => c.vote === "up").map((c) => c.id)).toEqual([run.campaigns[0].id, run.campaigns[2].id]);
    expect((run.chat!.find((m) => m.id === msg.id)!.cards![0] as ChoiceCard).answered).toContain(run.campaigns[0].name);
  });

  it("“None” asks questions with answers to click; “Other” rebuilds the campaigns in that direction", async () => {
    const { id } = await promptRun("Krem z filtrem, budżet 5000 zł, paczki, sprzedaż");
    await fillGaps(id);
    let run = (await getRun(id))!;
    let msg = run.chat!.at(-1)!;
    const none = await answerChoice(id, { messageId: msg.id, cardId: (msg.cards![0] as ChoiceCard).id, options: ["none"] });
    await none.work!();
    run = (await getRun(id))!;
    expect(run.status).toBe("questions");
    expect(run.questions!.items.every((q) => (q.options ?? []).length >= 2)).toBe(true);

    const other = await createNewRun({ url: "https://lumi.pl", brief: "Krem, budżet 5000 zł, paczki, sprzedaż", locale: "pl" });
    await fillGaps(other.id);
    run = (await getRun(other.id))!;
    msg = run.chat!.at(-1)!;
    const before = run.campaigns.length;
    const res = await answerChoice(other.id, { messageId: msg.id, cardId: (msg.cards![0] as ChoiceCard).id, options: [run.campaigns[0].id], other: "bardziej z humorem" });
    await res.work!();
    run = (await getRun(other.id))!;
    expect(run.guidance.at(-1)!.text).toContain("bardziej z humorem");
    expect(run.campaigns.length).toBeGreaterThan(before);
    expect(run.campaigns[0].vote).toBe("up");
  });

  it("the chat agent asks which campaign when it isn't clear; the click is the person's answer", async () => {
    const r = await createNewRun({ url: "https://lumi.pl", brief: "", locale: "pl" });
    await fillGaps(r.id);
    await updateRun(r.id, (x) => {
      x.chat = [...(x.chat ?? []), chatMessage("user", "dobierz więcej twórców")];
      x.chatBusy = true;
    });
    await handleChat(r.id);
    let run = (await getRun(r.id))!;
    const msg = run.chat!.at(-1)!;
    const card = msg.cards![0] as ChoiceCard;
    expect(card).toMatchObject({ kind: "choice", target: "chat" });
    const res = await answerChoice(r.id, { messageId: msg.id, cardId: card.id, options: [card.options[0].id] });
    expect(res.chat).toBe(true);
    run = (await getRun(r.id))!;
    expect(run.chat!.at(-1)).toMatchObject({ role: "user", text: card.options[0].label });
    expect(run.chatBusy).toBe(true);
  });
});
