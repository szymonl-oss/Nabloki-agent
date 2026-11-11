// Watching a video draft: the agent downloads what the creator linked, takes evenly spaced
// frames (ffmpeg) and, when a speech-to-text key is set, a transcript with times. The model
// then checks the frames and the words for the ad label, the code, required lines and claims.
import { execFile } from "node:child_process";
import { createRequire } from "node:module";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { DownloadError, safeDownload } from "./fetch";

const run = promisify(execFile);
const FRAMES = 8;

export type Frame = { at: number; data: string };
export type Spoken = { at: number; text: string };
export type Watched = { ok: true; url: string; duration: number; frames: Frame[]; transcript: Spoken[] | null } | { ok: false; url: string; reason: "not_video" | "cant_download" | "too_large" | "unsupported_site" };

/** Social posts can't be downloaded; a person opens them (or the agent checks the caption). */
const SOCIAL = /(^|\.)(instagram\.com|tiktok\.com|youtube\.com|youtu\.be|facebook\.com|fb\.watch|x\.com|twitter\.com)$/i;
const FILE = /\.(mp4|mov|m4v|webm|mkv|avi)(\?|$)/i;

/** The first link in a submission that may be a video: a file, a Drive or Dropbox share, or a social post. */
export function videoLinkIn(text: string): string | null {
  for (const m of text.matchAll(/https:\/\/[^\s<>"')]+/g)) {
    const u = m[0].replace(/[.,;:!?]+$/, "");
    let host = "";
    try {
      host = new URL(u).hostname;
    } catch {
      continue;
    }
    if (FILE.test(u) || /drive\.google\.com|dropbox\.com|wetransfer\.com|we\.tl|vimeo\.com/i.test(host) || SOCIAL.test(host)) return u;
  }
  return null;
}

/** A share link turned into one that gives the file itself. */
export function directUrl(url: string) {
  const u = new URL(url);
  if (/drive\.google\.com$/i.test(u.hostname)) {
    const id = /\/file\/d\/([\w-]+)/.exec(u.pathname)?.[1] ?? u.searchParams.get("id");
    if (id) return `https://drive.google.com/uc?export=download&id=${id}`;
  }
  if (/dropbox\.com$/i.test(u.hostname)) {
    u.searchParams.set("dl", "1");
    return u.toString();
  }
  return url;
}

/** FFMPEG_PATH, else the binary that comes with the app (ffmpeg-static), else the system one. */
export function ffmpeg() {
  if (process.env.FFMPEG_PATH) return process.env.FFMPEG_PATH;
  try {
    return (createRequire(import.meta.url)("ffmpeg-static") as string | null) ?? "ffmpeg";
  } catch {
    return "ffmpeg";
  }
}

/** The length in seconds, from what ffmpeg prints about the file. */
async function probeDuration(file: string) {
  const out = await run(ffmpeg(), ["-hide_banner", "-i", file], { timeout: 30_000 }).catch((e: { stderr?: string }) => ({ stderr: e.stderr ?? "" }));
  const m = /Duration: (\d+):(\d+):([\d.]+)/.exec(out.stderr ?? "");
  const d = m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : NaN;
  return Number.isFinite(d) && d > 0 ? d : null;
}

/** Evenly spaced frames (never the very first or last), small enough to send to the model. */
async function framesOf(file: string, dir: string, duration: number): Promise<Frame[]> {
  const times = Array.from({ length: FRAMES }, (_, i) => Math.round(((i + 0.5) * duration * 10) / FRAMES) / 10);
  const out: Frame[] = [];
  for (const [i, at] of times.entries()) {
    const jpg = path.join(dir, `f${i}.jpg`);
    await run(ffmpeg(), ["-v", "error", "-ss", String(at), "-i", file, "-frames:v", "1", "-vf", "scale='min(768,iw)':-2", "-q:v", "5", "-y", jpg], { timeout: 30_000 });
    const data = await readFile(jpg).catch(() => null);
    if (data) out.push({ at, data: data.toString("base64") });
  }
  return out;
}

/** What was said, with times (Deepgram); null without a key or on failure. */
async function transcribe(file: string, dir: string, language: string): Promise<Spoken[] | null> {
  const key = process.env.DEEPGRAM_API_KEY;
  if (!key) return null;
  const audio = path.join(dir, "a.mp3");
  await run(ffmpeg(), ["-v", "error", "-i", file, "-vn", "-ac", "1", "-ar", "16000", "-b:a", "48k", "-y", audio], { timeout: 120_000 });
  const res = await fetch(`https://api.deepgram.com/v1/listen?smart_format=true&utterances=true&detect_language=true${language ? `&language=${encodeURIComponent(language)}` : ""}`, {
    method: "POST",
    headers: { Authorization: `Token ${key}`, "Content-Type": "audio/mpeg" },
    body: new Uint8Array(await readFile(audio)),
    signal: AbortSignal.timeout(120_000),
  }).catch(() => null);
  if (!res?.ok) return null;
  const data = (await res.json().catch(() => null)) as { results?: { utterances?: { start: number; transcript: string }[] } } | null;
  return (data?.results?.utterances ?? []).map((u) => ({ at: Math.round(u.start * 10) / 10, text: u.transcript }));
}

type Watcher = (url: string, language: string) => Promise<Watched>;
let override: Watcher | null = null;
export const setVideoWatcherForTests = (w: Watcher | null) => {
  override = w;
};

/** Frames and words from a video file on disk (dir: a scratch folder for the pieces). */
export async function watchFile(file: string, dir: string, language: string): Promise<Omit<Extract<Watched, { ok: true }>, "url"> | { ok: false; reason: "not_video" }> {
  const duration = await probeDuration(file).catch(() => null);
  if (!duration) return { ok: false, reason: "not_video" };
  const frames = await framesOf(file, dir, duration);
  if (!frames.length) return { ok: false, reason: "not_video" };
  const transcript = await transcribe(file, dir, language).catch(() => null);
  return { ok: true, duration, frames, transcript };
}

export async function watchVideo(url: string, language: string): Promise<Watched> {
  if (override) return override(url, language);
  if (SOCIAL.test(new URL(url).hostname)) return { ok: false, url, reason: "unsupported_site" };
  const dir = await mkdtemp(path.join(tmpdir(), "nabloki-video-"));
  try {
    const got = await safeDownload(directUrl(url)).catch((e: unknown) => e);
    if (got instanceof DownloadError) return { ok: false, url, reason: got.message === "too_large" ? "too_large" : "cant_download" };
    if (got instanceof Error || !got) return { ok: false, url, reason: "cant_download" };
    const { bytes } = got as { bytes: Buffer };
    const file = path.join(dir, "v");
    await writeFile(file, bytes);
    return { url, ...(await watchFile(file, dir, language)) } as Watched;
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

export { clock } from "./clock";
