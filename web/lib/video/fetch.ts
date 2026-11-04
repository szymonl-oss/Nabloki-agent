// Downloads a file a creator linked to, safely: https only, public addresses only (no
// localhost, private or cloud-metadata ranges, also after every redirect), with a size
// and time limit. Used for video drafts shared as a link.
import type { LookupAddress } from "node:dns";
import { lookup } from "node:dns/promises";
import https from "node:https";
import { isIP } from "node:net";

const MAX_BYTES = 200 * 1024 * 1024;
const TIMEOUT_MS = 90_000;

function privateAddress(ip: string) {
  if (isIP(ip) === 6) {
    const v = ip.toLowerCase();
    if (v.startsWith("::ffff:")) return privateAddress(v.slice(7));
    return v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80");
  }
  const [a, b] = ip.split(".").map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

export async function publicUrl(raw: string) {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password) return false;
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addresses = isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => []);
  return addresses.length > 0 && addresses.every((a) => !privateAddress(a.address));
}

export class DownloadError extends Error {}

/**
 * DNS lookup for the actual connection: refuses private addresses at connect time, so a name
 * that resolves to a public address for the check and a private one later can't get through.
 */
function guardedLookup(hostname: string, options: object, callback: (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void) {
  lookup(hostname, { all: true })
    .then((addrs) => {
      if (!addrs.length || addrs.some((a) => privateAddress(a.address))) return callback(Object.assign(new Error("not_public"), { code: "ENOTFOUND" }), "", 0);
      if ((options as { all?: boolean }).all) return callback(null, addrs);
      callback(null, addrs[0].address, addrs[0].family);
    })
    .catch((e) => callback(e, "", 0));
}

function getOnce(url: string, signal: AbortSignal): Promise<{ status: number; location: string | null; length: number; type: string; body: NodeJS.ReadableStream }> {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { lookup: guardedLookup as never, signal, headers: { "User-Agent": "Nabloki content check" } }, (res) => {
      resolve({ status: res.statusCode ?? 0, location: res.headers.location ?? null, length: Number(res.headers["content-length"] ?? 0), type: String(res.headers["content-type"] ?? ""), body: res });
    });
    req.on("error", (e) => reject(e.message === "not_public" ? new DownloadError("not_public") : e));
  });
}

/** The bytes behind a public https link, following up to 4 redirects, each one checked again. */
export async function safeDownload(raw: string): Promise<{ bytes: Buffer; type: string }> {
  let current = raw;
  const deadline = AbortSignal.timeout(TIMEOUT_MS);
  for (let hop = 0; hop < 5; hop++) {
    if (!(await publicUrl(current))) throw new DownloadError("not_public");
    const res = await getOnce(current, deadline);
    if (res.status >= 300 && res.status < 400 && res.location) {
      res.body.resume();
      current = new URL(res.location, current).toString();
      continue;
    }
    if (res.status < 200 || res.status >= 300) {
      res.body.resume();
      throw new DownloadError(`http_${res.status}`);
    }
    if (res.length > MAX_BYTES) {
      res.body.resume();
      throw new DownloadError("too_large");
    }
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of res.body as AsyncIterable<Buffer>) {
      size += chunk.byteLength;
      if (size > MAX_BYTES) throw new DownloadError("too_large");
      chunks.push(chunk);
    }
    return { bytes: Buffer.concat(chunks), type: res.type };
  }
  throw new DownloadError("too_many_redirects");
}
