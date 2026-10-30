// Secrets for connected accounts (mailbox passwords, OAuth refresh tokens, store
// tokens) are encrypted at rest with AES-256-GCM. The key never leaves the server.
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export class SecretKeyMissing extends Error {
  constructor() {
    super("secret_key_missing");
  }
}

export const secretsEnabled = () => Boolean(process.env.NABLOKI_SECRET_KEY && process.env.NABLOKI_SECRET_KEY.length >= 16);

function key() {
  if (!secretsEnabled()) throw new SecretKeyMissing();
  return createHash("sha256").update(process.env.NABLOKI_SECRET_KEY!).digest();
}

export function encryptJson(value: unknown): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return `v1:${Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64")}`;
}

export function decryptJson<T>(sealed: string): T {
  if (!sealed.startsWith("v1:")) throw new Error("unknown secret format");
  const raw = Buffer.from(sealed.slice(3), "base64");
  const decipher = createDecipheriv("aes-256-gcm", key(), raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  return JSON.parse(Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8")) as T;
}

/** Short signed values (OAuth state): payload.signature, checked in constant time. */
export function sign(payload: string) {
  const mac = createHmac("sha256", key()).update(payload).digest("base64url");
  return `${payload}.${mac}`;
}

export function verifySigned(value: string): string | null {
  const i = value.lastIndexOf(".");
  if (i < 1) return null;
  const payload = value.slice(0, i);
  const expected = Buffer.from(sign(payload).slice(i + 1));
  const given = Buffer.from(value.slice(i + 1));
  return expected.length === given.length && timingSafeEqual(expected, given) ? payload : null;
}
