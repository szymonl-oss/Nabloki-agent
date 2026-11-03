import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { POST as checkRoute } from "@/app/api/runs/[id]/outreach/check/route";
import { createNewRun, fillGaps } from "@/lib/agent/pipeline";
import { createSession, register, SESSION_COOKIE } from "@/lib/auth";
import { contractDeviations, decisionsFor, withEdit, type Decision } from "@/lib/decisions";
import { approveBatch } from "@/lib/decisions/batch";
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
    expect(first.facts.map((f) => f.label)).toContain("Twój limit (" + first.creator!.tier + ")");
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
    expect(result).toEqual({ done: [a.key, b.key], skipped: [] });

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
    expect(result).toEqual({ done: [a.key], skipped: [b.key, "msg:nope"] });
    expect(await approveBatch(runId, "contracts", [a.key], "boss@agency.pl")).toEqual({ done: [], skipped: [a.key] });
  });
});
