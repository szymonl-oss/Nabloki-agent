// Adding a client: works for an agency, and every refusal says exactly what to fix.
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { POST } from "@/app/api/clients/route";
import { createSession, register, SESSION_COOKIE } from "@/lib/auth";

beforeEach(async () => {
  process.env.NABLOKI_DATA_DIR = await mkdtemp(path.join(tmpdir(), "nabloki-clients-"));
  process.env.ADMIN_EMAIL = "boss@agency.pl";
  delete process.env.STRIPE_SECRET_KEY;
});

async function add(cookie: string, body: Record<string, unknown>) {
  const res = await POST(new Request("http://localhost/api/clients", { method: "POST", headers: { cookie, "Content-Type": "application/json" }, body: JSON.stringify(body) }));
  return { status: res.status, body: (await res.json()) as { error?: string; client?: { id: string } } };
}

describe("adding a client", () => {
  it("adds as many clients as needed and names each problem", async () => {
    const boss = await register({ email: "boss@agency.pl", password: "correct horse battery", name: "Boss", invite: null });
    const cookie = `${SESSION_COOKIE}=${await createSession(boss)}`;
    for (const [name, url] of [["Lumi", "lumi.pl"], ["Roma", "https://pizzeria-roma.pl/menu"], ["Herbata", "instagram.com/herbata"]]) expect((await add(cookie, { name, url })).status).toBe(201);
    expect((await add(cookie, { name: "Świece", url: "", brief: "Ręcznie robione świece sojowe, targi i Instagram." })).status).toBe(201);
    expect((await add(cookie, { name: "", url: "lumi.pl" })).body.error).toBe("name_required");
    expect((await add(cookie, { name: "X", url: "to nie jest link" })).body.error).toBe("invalid_url");
    expect((await add(cookie, { name: "X", url: "", brief: "za krótko" })).body.error).toBe("url_or_description");
    expect((await add(cookie, { name: "x".repeat(130), url: "lumi.pl" })).body.error).toBe("name_too_long");
  });
});
