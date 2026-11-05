// The landing page's "book a call" form: what's saved, what the team is told, what's refused.
import { mkdtemp } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { POST } from "@/app/api/waitlist/route";
import { describeSignup, listSignups } from "@/lib/waitlist";

let slack: Server;
const posted: string[] = [];
beforeAll(async () => {
  slack = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      posted.push(JSON.parse(raw).text);
      res.end("ok");
    });
  });
  await new Promise<void>((r) => slack.listen(0, "127.0.0.1", r));
});
afterAll(() => slack.close());

let ip = 0;
beforeEach(async () => {
  process.env.NABLOKI_DATA_DIR = await mkdtemp(path.join(tmpdir(), "nabloki-talk-"));
  process.env.SLACK_WEBHOOK_URL = `http://127.0.0.1:${(slack.address() as AddressInfo).port}/hook`;
  delete process.env.DATABASE_URL;
  posted.length = 0;
  ip++;
});

const ask = (body: Record<string, unknown>) =>
  POST(new Request("http://localhost/api/waitlist", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": `10.0.0.${ip}` }, body: JSON.stringify(body) }));

describe("book a call", () => {
  it("saves who wants a call and how to reach them, and tells the team on Slack", async () => {
    const res = await ask({ name: "Ola", email: "Ola@Lumi.pl", brand: "Lumi Skin", role: "brand", phone: "+48 600 100 200", preferred: "morning", locale: "pl" });
    expect(res.status).toBe(200);
    const [saved] = await listSignups();
    expect(saved).toMatchObject({ name: "Ola", email: "ola@lumi.pl", brand: "Lumi Skin", role: "brand", phone: "+48 600 100 200", preferred: "morning" });
    expect(posted[0]).toContain("Nowa prośba o rozmowę: Ola <ola@lumi.pl>");
    expect(posted[0]).toContain("+48 600 100 200");
    expect(posted[0]).toContain("rano");
  });

  it("the phone is optional; a made-up phone or time is refused; bots get a quiet OK", async () => {
    expect((await ask({ name: "Kuba", email: "kuba@agencja.pl", role: "agency", locale: "pl" })).status).toBe(200);
    expect((await listSignups())[0]).toMatchObject({ phone: "", preferred: "" });
    expect((await ask({ name: "X", email: "x@x.pl", phone: "<script>", locale: "pl" })).status).toBe(400);
    expect((await ask({ name: "X", email: "x@x.pl", preferred: "midnight", locale: "pl" })).status).toBe(400);
    expect((await ask({ name: "Bot", email: "bot@spam.pl", website: "http://spam", locale: "pl" })).status).toBe(200);
    expect((await listSignups()).some((s) => s.email === "bot@spam.pl")).toBe(false);
  });

  it("old waitlist entries without call details still read fine", () => {
    expect(describeSignup({ email: "a@b.pl", brand: "", role: "other", locale: "en" })).toContain("(bez imienia) <a@b.pl>");
  });
});
