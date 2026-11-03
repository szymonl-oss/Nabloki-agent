import { mkdtemp } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createNewRun, fillGaps } from "@/lib/agent/pipeline";
import { decisionsFor } from "@/lib/decisions";
import { saveConnection } from "@/lib/integrations";
import { applyAction } from "@/lib/outreach/actions";
import { defaultSettings } from "@/lib/outreach/policy";
import { startOutreach } from "@/lib/outreach/runner";
import { productionStep } from "@/lib/production/runner";
import type { Production } from "@/lib/production/schemas";
import { parseAddress, type ShippingAccount } from "@/lib/shipping";
import { getRun, updateRun } from "@/lib/store";
import { createWorkspace } from "@/lib/workspace";

// A stand-in for the carrier aggregator: one shipment, two rates, a label and a tracker.
const calls: string[] = [];
let delivered = false;
let failBuy = false;
let server: Server;
beforeAll(async () => {
  server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      calls.push(`${req.method} ${req.url}`);
      const ok = (data: unknown) => {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(data));
      };
      if (req.headers.authorization !== `Basic ${Buffer.from("EZTK_test_key_123:").toString("base64")}`) {
        res.writeHead(401, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({ error: { message: "bad key" } }));
      }
      if (req.url === "/addresses") return ok({ id: "adr_1" });
      if (req.url === "/shipments" && req.method === "POST") {
        const s = JSON.parse(body).shipment;
        if (!s.to_address.zip) return ok({ id: "shp_x", rates: [] });
        return ok({ id: "shp_1", rates: [{ id: "rate_exp", rate: "31.50", currency: "EUR", carrier: "DHL", service: "Express" }, { id: "rate_std", rate: "9.80", currency: "EUR", carrier: "DPD", service: "Classic" }] });
      }
      if (req.url === "/shipments/shp_1/buy") {
        if (failBuy) {
          res.writeHead(422, { "Content-Type": "application/json" });
          return res.end(JSON.stringify({ error: { message: "insufficient funds" } }));
        }
        expect(JSON.parse(body)).toEqual({ rate: { id: "rate_std" } });
        return ok({ tracking_code: "DPD123456", postage_label: { label_url: "https://labels.example/1.pdf" }, tracker: { public_url: "https://track.example/DPD123456" } });
      }
      if (req.url === "/shipments/shp_1") return ok({ status: "purchased", tracker: { status: delivered ? "delivered" : "in_transit" } });
      res.writeHead(404);
      res.end("{}");
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  process.env.EASYPOST_API_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => server.close());

beforeEach(async () => {
  process.env.NABLOKI_DATA_DIR = await mkdtemp(path.join(tmpdir(), "nabloki-ship-"));
  process.env.NABLOKI_DEMO = "1";
  process.env.NABLOKI_DEMO_DELAY_MS = "0";
  process.env.NABLOKI_SECRET_KEY = "test-secret-key-0123456789";
  process.env.ADMIN_EMAIL = "boss@brand.de";
  calls.length = 0;
  delivered = false;
  failBuy = false;
});

const account: ShippingAccount = { provider: "easypost", apiKey: "EZTK_test_key_123", from: { name: "Lumi GmbH", street1: "Hauptstr. 1", city: "Berlin", zip: "10115", country: "DE" } };

/** A real (not demo) campaign with one agreed deal whose creator just sent an address. */
async function agreedWithAddress(address: string) {
  const ws = await createWorkspace("Lumi");
  const created = await createNewRun({ url: "https://lumi.de", brief: "", locale: "pl", workspaceId: ws.id });
  await fillGaps(created.id);
  const run = (await getRun(created.id))!;
  await startOutreach(run.id, [run.creators[0].id], { ...defaultSettings({ brand: run.brand!, currency: "EUR", locale: "pl" }), vetoHours: 0 });
  await saveConnection({ workspaceId: ws.id, clientId: null, kind: "shipping", provider: "easypost", label: "EasyPost", secret: account });
  const production: Production = {
    stage: "details",
    address,
    postingDate: null,
    contract: { text: "Umowa", status: "sent" },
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
  await updateRun(run.id, (r) => {
    r.demo = false;
    r.brand!.market = { ...r.brand!.market!, country: "DE" } as never;
    const d = r.outreach!.deals[0];
    d.status = "agreed";
    d.email = "ola@example.com";
    d.messages = [];
    d.production = production;
  });
  return { runId: run.id, dealId: (await getRun(run.id))!.outreach!.deals[0].id };
}

const deal = async (runId: string) => (await getRun(runId))!.outreach!.deals[0];

describe("reading an address for the carrier", () => {
  it("splits a free-text address in different countries", () => {
    expect(parseAddress("Anna Kowalska, ul. Testowa 1/2, 00-001 Warszawa", "PL")).toMatchObject({ name: "Anna Kowalska", street1: "ul. Testowa 1/2", zip: "00-001", city: "Warszawa", country: "PL" });
    expect(parseAddress("Jane Doe\n12 Main St\nAustin, TX 78701\nUSA", "PL")).toMatchObject({ street1: "12 Main St", zip: "78701", country: "US" });
    expect(parseAddress("Max Muster, Hauptstr. 5, 10115 Berlin, DE", "PL")).toMatchObject({ zip: "10115", city: "Berlin", country: "DE" });
    expect(parseAddress("just a name", "PL")).toBeNull();
  });
});

describe("shipping through the carrier account", () => {
  it("prepares the cheapest rate, waits for a click, buys the label and tells the creator", async () => {
    const { runId, dealId } = await agreedWithAddress("Ola Nowak, Ostseestr. 12, 10409 Berlin, Deutschland");
    await productionStep(runId);

    let d = await deal(runId);
    expect(d.production!.shipping).toMatchObject({ status: "quoted", quote: { rateId: "rate_std", amount: 9.8, carrier: "DPD", to: { city: "Berlin", country: "DE" } } });
    expect(calls).not.toContain("POST /shipments/shp_1/buy");

    // The card says what happens and what it costs; nothing is bought before the click.
    const card = decisionsFor((await getRun(runId))!, { locale: "pl" }).find((x) => x.kind === "shipping")!;
    expect(card.title).toBe(`Nadaj paczkę: ${d.creatorName}`);
    expect(card.facts.find((f) => f.label === "Koszt etykiety")!.value).toMatch(/9,80/);
    expect(card.flags).toEqual([]);
    expect(card.options.map((o) => o.id)).toEqual(["ship", "self"]);
    expect(card.options[0].effects.join(" ")).toContain("numer przesyłki");
    await productionStep(runId);
    expect(calls).not.toContain("POST /shipments/shp_1/buy");

    await applyAction(runId, { action: "ship_label", dealId }, "boss@brand.de");
    expect((await deal(runId)).production!.shipping.status).toBe("approved");
    await productionStep(runId);

    d = await deal(runId);
    expect(d.production!.shipping).toMatchObject({ status: "shipped", tracking: { code: "DPD123456", labelUrl: "https://labels.example/1.pdf" } });
    expect(d.production!.task).toBeNull();
    const tracking = d.messages.find((m) => m.kind === "tracking")!;
    expect(tracking.body).toContain("DPD123456");
    expect(tracking.body).toContain("https://track.example/DPD123456");
    expect(tracking.status).toBe("scheduled");

    // Delivery is checked a few times a day, by itself.
    delivered = true;
    await productionStep(runId);
    expect((await deal(runId)).production!.shipping.deliveredAt).toBeFalsy();
    await updateRun(runId, (r) => {
      r.outreach!.deals[0].production!.shipping.checkedAt = new Date(Date.now() - 7 * 3600_000).toISOString();
    });
    await productionStep(runId);
    d = await deal(runId);
    expect(d.production!.shipping.deliveredAt).toBeTruthy();
    expect((await getRun(runId))!.outreach!.events.some((e) => e.kind === "delivered")).toBe(true);
  });

  it("flags shipping abroad and falls back to shipping by hand when buying fails", async () => {
    const { runId, dealId } = await agreedWithAddress("Ola Nowak, ul. Testowa 1, 00-001 Warszawa, Polska");
    await productionStep(runId);
    const card = decisionsFor((await getRun(runId))!, { locale: "pl" }).find((x) => x.kind === "shipping")!;
    expect(card.flags.join(" ")).toContain("za granicę (PL)");

    failBuy = true;
    await applyAction(runId, { action: "ship_label", dealId }, "boss@brand.de");
    await productionStep(runId);
    const d = await deal(runId);
    expect(d.production!.shipping.status).toBe("manual");
    expect(d.production!.task).toMatchObject({ kind: "ship_manually", note: expect.stringContaining("insufficient funds") });
    expect(d.messages.some((m) => m.kind === "tracking")).toBe(false);
  });

  it("\"I'll ship it myself\" buys nothing; an unreadable address goes to the manual path", async () => {
    const a = await agreedWithAddress("Ola Nowak, Ostseestr. 12, 10409 Berlin");
    await productionStep(a.runId);
    await applyAction(a.runId, { action: "mark_shipped", dealId: a.dealId }, "boss@brand.de");
    await productionStep(a.runId);
    expect((await deal(a.runId)).production!.shipping.status).toBe("shipped");
    expect(calls).not.toContain("POST /shipments/shp_1/buy");

    const b = await agreedWithAddress("paczkomat przy domu");
    await productionStep(b.runId);
    const d = await deal(b.runId);
    expect(d.production!.shipping.status).toBe("manual");
    expect(d.production!.task?.note).toContain("Nie udało się odczytać adresu");
  });
});
