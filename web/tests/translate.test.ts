import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNewRun, fillGaps } from "@/lib/agent/pipeline";
import { decisionsFor } from "@/lib/decisions";
import { applyAction } from "@/lib/outreach/actions";
import { defaultSettings } from "@/lib/outreach/policy";
import { startOutreach } from "@/lib/outreach/runner";
import { newMessage } from "@/lib/outreach/state";
import { getRun, updateRun } from "@/lib/store";
import { fingerprint, foreign, setTranslatorForTests, translatePending } from "@/lib/translate";

beforeEach(async () => {
  process.env.NABLOKI_DATA_DIR = await mkdtemp(path.join(tmpdir(), "nabloki-tr-"));
  process.env.NABLOKI_DEMO = "1";
  process.env.NABLOKI_DEMO_DELAY_MS = "0";
});
afterEach(() => setTranslatorForTests(null));

describe("translations for the person", () => {
  it("only a different language needs one; a translation belongs to exactly one text", () => {
    expect(foreign({ language: "ja" }, "pl")).toBe(true);
    expect(foreign({ language: "pl" }, "pl")).toBe(false);
    expect(fingerprint("abc")).not.toBe(fingerprint("abd"));
  });

  it("a Japanese reply and the agent's draft get a translation on the card; an edit makes it stale", async () => {
    const created = await createNewRun({ url: "https://example.com", brief: "", locale: "pl" });
    await fillGaps(created.id);
    const run = (await getRun(created.id))!;
    await startOutreach(run.id, [run.creators[0].id], { ...defaultSettings({ brand: run.brand!, currency: "PLN", locale: "pl" }), vetoHours: 0 });
    const draft = "ありがとうございます！報酬は1000PLNでいかがでしょうか。";
    await updateRun(run.id, (r) => {
      r.outreach!.paused = true;
      const d = r.outreach!.deals[0];
      d.language = "ja";
      d.email = "aiko@example.jp";
      d.messages = [
        newMessage({ direction: "in", kind: "inbound", subject: "Re", body: "こんにちは、興味があります。料金はいくらですか？", status: "received", sendAt: null, sentAt: new Date().toISOString() }),
        newMessage({ direction: "out", kind: "reply", subject: "Re", body: draft, status: "awaiting_approval", sendAt: null }),
      ];
    });

    // Before the translation arrives the card says it's coming.
    let card = decisionsFor((await getRun(run.id))!, { locale: "pl" }).find((d) => d.kind === "message")!;
    expect(card.translation).toMatchObject({ text: null, note: expect.stringContaining("JA") });

    const asked: string[] = [];
    setTranslatorForTests(async (items, to) => {
      asked.push(...items.map((i) => `${i.from}>${to}`));
      return items.map((i) => ({ id: i.id, text: i.text.includes("料金") ? "Cześć, jestem zainteresowana. Jaka jest stawka?" : "Dziękujemy! Czy 1000 PLN wynagrodzenia pasuje?" }));
    });
    expect(await translatePending(run.id)).toBe(2);
    expect(asked).toEqual(["ja>pl", "ja>pl"]);
    expect(await translatePending(run.id)).toBe(0);

    card = decisionsFor((await getRun(run.id))!, { locale: "pl" }).find((d) => d.kind === "message")!;
    expect(card.body).toBe(draft);
    expect(card.translation).toMatchObject({ text: "Dziękujemy! Czy 1000 PLN wynagrodzenia pasuje?", note: expect.stringContaining("twórca dostanie oryginał") });
    expect(card.sources.at(-1)).toMatchObject({ label: expect.stringContaining("przetłumaczona z JA"), text: expect.stringContaining("Jaka jest stawka?") });

    // The person edits the Japanese text: the old translation no longer fits it.
    const msg = (await getRun(run.id))!.outreach!.deals[0].messages[1];
    await applyAction(run.id, { action: "edit", messageId: msg.id, subject: "Re", body: `${draft} 2` }, "boss@x.pl");
    card = decisionsFor((await getRun(run.id))!, { locale: "pl" }).find((d) => d.kind === "message")!;
    expect(card.translation?.text).toBeNull();
    expect(await translatePending(run.id)).toBe(1);
  });

  it("a creator in the person's language needs nothing", async () => {
    const created = await createNewRun({ url: "https://example.com", brief: "", locale: "pl" });
    await fillGaps(created.id);
    const run = (await getRun(created.id))!;
    await startOutreach(run.id, [run.creators[0].id], { ...defaultSettings({ brand: run.brand!, currency: "PLN", locale: "pl" }), vetoHours: 0 });
    await updateRun(run.id, (r) => {
      r.outreach!.deals[0].language = "pl";
    });
    setTranslatorForTests(async () => {
      throw new Error("should not be called");
    });
    expect(await translatePending(run.id)).toBe(0);
  });
});
