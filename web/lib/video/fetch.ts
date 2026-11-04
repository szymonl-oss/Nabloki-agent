// Downloads a file a creator linked to, safely: https only, public addresses only (no
// localhost, private or cloud-metadata ranges, also after every redirect), with a size
// and time limit. Used for video drafts shared as a link.
import { lookup } from "node:dns/promises";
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

/** The bytes behind a public https link, following up to 4 redirects, each one checked again. */
export async function safeDownload(raw: string): Promise<{ bytes: Buffer; type: string }> {
  let current = raw;
  const deadline = AbortSignal.timeout(TIMEOUT_MS);
  for (let hop = 0; hop < 5; hop++) {
    if (!(await publicUrl(current))) throw new DownloadError("not_public");
    const res = await fetch(current, { redirect: "manual", signal: deadline, headers: { "User-Agent": "Nabloki content check" } });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      current = new URL(res.headers.get("location")!, current).toString();
      continue;
    }
    if (!res.ok || !res.body) throw new DownloadError(`http_${res.status}`);
    if (Number(res.headers.get("content-length") ?? 0) > MAX_BYTES) throw new DownloadError("too_large");
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      size += chunk.byteLength;
      if (size > MAX_BYTES) throw new DownloadError("too_large");
      chunks.push(Buffer.from(chunk));
    }
    return { bytes: Buffer.concat(chunks), type: res.headers.get("content-type") ?? "" };
  }
  throw new DownloadError("too_many_redirects");
}
