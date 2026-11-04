import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createNewRun, fillGaps } from "@/lib/agent/pipeline";
import { register } from "@/lib/auth";
import { backupState, dailyBackup, seal, signedPut, snapshot, unseal } from "@/lib/backup";

beforeEach(async () => {
  process.env.NABLOKI_DATA_DIR = await mkdtemp(path.join(tmpdir(), "nabloki-backup-"));
  process.env.NABLOKI_DEMO = "1";
  process.env.NABLOKI_DEMO_DELAY_MS = "0";
  process.env.NABLOKI_SECRET_KEY = "test-secret-key-0123456789";
  process.env.ADMIN_EMAIL = "owner@nabloki.test";
});
afterEach(() => {
  vi.restoreAllMocks();
  for (const k of ["BACKUP_S3_ENDPOINT", "BACKUP_S3_BUCKET", "BACKUP_S3_ACCESS_KEY", "BACKUP_S3_SECRET_KEY"]) delete process.env[k];
});

describe("backups", () => {
  it("a full copy: accounts and campaigns, encrypted, readable only with the app's key", async () => {
    const owner = await register({ email: "owner@nabloki.test", password: "correct horse battery", name: "Owner", invite: null });
    const run = await createNewRun({ url: "https://lumi.pl", brief: "", locale: "pl", workspaceId: owner.workspaceId! });
    await fillGaps(run.id);
    const file = seal(await snapshot());
    expect(file.subarray(0, 4).toString()).toBe("NBK1");
    expect(file.includes(Buffer.from("owner@nabloki.test"))).toBe(false); // nothing readable inside
    const back = unseal(file);
    expect(back.runs.map((r) => r.id)).toEqual([run.id]);
    expect(back.kv.some((r) => r.collection === "users" && (r.data as { email: string }).email === "owner@nabloki.test")).toBe(true);
    process.env.NABLOKI_SECRET_KEY = "another-secret-key-0123456789";
    expect(() => unseal(file)).toThrow();
  });

  it("once a day to the bucket, with a signed request; a failure is recorded for the panel", async () => {
    Object.assign(process.env, { BACKUP_S3_ENDPOINT: "https://acc.r2.cloudflarestorage.com", BACKUP_S3_BUCKET: "nabloki-backups", BACKUP_S3_ACCESS_KEY: "AKID", BACKUP_S3_SECRET_KEY: "secret" });
    const calls: { url: string; init: RequestInit }[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
      calls.push({ url: String(url), init: init! });
      return new Response(null, { status: calls.length === 1 ? 200 : 500 });
    });
    const now = new Date("2026-11-04T03:00:00Z");
    expect(await dailyBackup(now)).toBe(true);
    expect(calls[0].url).toBe("https://acc.r2.cloudflarestorage.com/nabloki-backups/nabloki/2026-11-04.nbk");
    expect((calls[0].init.headers as Record<string, string>).authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=AKID\/20261104\/auto\/s3\/aws4_request, SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/);
    expect(unseal(Buffer.from(calls[0].init.body as Uint8Array)).version).toBe(1);
    // The same day again: nothing to do.
    expect(await dailyBackup(new Date("2026-11-04T09:00:00Z"))).toBeNull();
    // The next day the upload fails: the panel sees it.
    await expect(dailyBackup(new Date("2026-11-05T03:00:00Z"))).rejects.toThrow("upload_500");
    expect(await backupState()).toMatchObject({ lastOk: false, lastError: "upload_500" });
  });

  it("the signature changes with the content", () => {
    const b = { endpoint: "https://s3.eu-central-1.amazonaws.com", bucket: "b", region: "eu-central-1", accessKey: "A", secretKey: "S" };
    const at = new Date("2026-01-01T00:00:00Z");
    expect(signedPut(b, "x.nbk", Buffer.from("one"), at).headers.authorization).not.toBe(signedPut(b, "x.nbk", Buffer.from("two"), at).headers.authorization);
  });
});
