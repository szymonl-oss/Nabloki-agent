// Backups: the whole store (accounts, companies, campaigns, conversations) as one file,
// compressed and encrypted with NABLOKI_SECRET_KEY, once a day to an S3-compatible bucket
// (AWS S3, Cloudflare R2, Backblaze B2…) and on demand from the owner's panel.
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";
import type { Run } from "./agent/schemas";
import { kvDump, kvGet, kvSet } from "./kv";
import { getRun, listAllRunIds } from "./store";

export type Snapshot = { version: 1; at: string; kv: { collection: string; id: string; data: unknown }[]; runs: Run[] };

export async function snapshot(): Promise<Snapshot> {
  const ids = await listAllRunIds();
  const runs = (await Promise.all(ids.map((id) => getRun(id)))).filter((r): r is Run => Boolean(r));
  // The backup bookkeeping itself isn't worth keeping inside the backup.
  const kv = (await kvDump()).filter((r) => r.collection !== "backupState");
  return { version: 1, at: new Date().toISOString(), kv, runs };
}

function key() {
  const secret = process.env.NABLOKI_SECRET_KEY;
  if (!secret || secret.length < 16) throw new Error("secret_key_missing");
  return createHash("sha256").update(`nabloki-backup:${secret}`).digest();
}

/** "NBK1" + IV + tag + AES-256-GCM(gzip(JSON)). Unreadable without the app's secret key. */
export function seal(s: Snapshot): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([cipher.update(gzipSync(JSON.stringify(s))), cipher.final()]);
  return Buffer.concat([Buffer.from("NBK1"), iv, cipher.getAuthTag(), body]);
}

export function unseal(file: Buffer): Snapshot {
  if (file.subarray(0, 4).toString() !== "NBK1") throw new Error("not_a_backup");
  const decipher = createDecipheriv("aes-256-gcm", key(), file.subarray(4, 16));
  decipher.setAuthTag(file.subarray(16, 32));
  return JSON.parse(gunzipSync(Buffer.concat([decipher.update(file.subarray(32)), decipher.final()])).toString("utf8"));
}

// ---- Upload (AWS Signature V4, one PUT) ----

type Bucket = { endpoint: string; bucket: string; region: string; accessKey: string; secretKey: string };
export function bucketConfig(): Bucket | null {
  const e = process.env;
  if (!e.BACKUP_S3_ENDPOINT || !e.BACKUP_S3_BUCKET || !e.BACKUP_S3_ACCESS_KEY || !e.BACKUP_S3_SECRET_KEY) return null;
  return { endpoint: e.BACKUP_S3_ENDPOINT.replace(/\/$/, ""), bucket: e.BACKUP_S3_BUCKET, region: e.BACKUP_S3_REGION || "auto", accessKey: e.BACKUP_S3_ACCESS_KEY, secretKey: e.BACKUP_S3_SECRET_KEY };
}

const hex = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");
const hmac = (k: Buffer | string, s: string) => createHmac("sha256", k).update(s).digest();

/** A signed S3 PUT request (path-style), so any S3-compatible storage works without an SDK. */
export function signedPut(b: Bucket, objectKey: string, body: Buffer, now = new Date()) {
  const url = new URL(`${b.endpoint}/${b.bucket}/${objectKey.split("/").map(encodeURIComponent).join("/")}`);
  const amzDate = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const day = amzDate.slice(0, 8);
  const payloadHash = hex(body);
  const headers: Record<string, string> = { host: url.host, "x-amz-content-sha256": payloadHash, "x-amz-date": amzDate, "content-type": "application/octet-stream" };
  const signedHeaders = Object.keys(headers).sort().join(";");
  const canonical = ["PUT", url.pathname, "", ...Object.keys(headers).sort().map((h) => `${h}:${headers[h]}`), "", signedHeaders, payloadHash].join("\n");
  const scope = `${day}/${b.region}/s3/aws4_request`;
  const toSign = ["AWS4-HMAC-SHA256", amzDate, scope, hex(canonical)].join("\n");
  const signingKey = hmac(hmac(hmac(hmac(`AWS4${b.secretKey}`, day), b.region), "s3"), "aws4_request");
  const signature = createHmac("sha256", signingKey).update(toSign).digest("hex");
  return { url: url.toString(), headers: { ...headers, authorization: `AWS4-HMAC-SHA256 Credential=${b.accessKey}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}` } };
}

type BackupState = { lastAt: string | null; lastOk: boolean; lastError: string | null; lastSize: number };
export const backupState = async (): Promise<BackupState> => (await kvGet<BackupState>("backupState", "daily")) ?? { lastAt: null, lastOk: false, lastError: null, lastSize: 0 };

/** Once a day (called from the agent's timer): a new encrypted copy in the bucket. */
export async function dailyBackup(now = new Date()) {
  const b = bucketConfig();
  if (!b) return null;
  const state = await backupState();
  const since = state.lastAt ? now.getTime() - Date.parse(state.lastAt) : Infinity;
  // A good copy lasts the day; after a failure, try again in an hour (not on every tick).
  if (since < (state.lastOk ? 23 : 1) * 3600_000) return null;
  try {
    const file = seal(await snapshot());
    const req = signedPut(b, `nabloki/${now.toISOString().slice(0, 10)}.nbk`, file, now);
    const res = await fetch(req.url, { method: "PUT", headers: req.headers, body: new Uint8Array(file), signal: AbortSignal.timeout(120_000) });
    if (!res.ok) throw new Error(`upload_${res.status}`);
    await kvSet<BackupState>("backupState", "daily", { lastAt: now.toISOString(), lastOk: true, lastError: null, lastSize: file.length });
    return true;
  } catch (err) {
    await kvSet<BackupState>("backupState", "daily", { ...state, lastAt: now.toISOString(), lastOk: false, lastError: err instanceof Error ? err.message : String(err) });
    throw err;
  }
}
