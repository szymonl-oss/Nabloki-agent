import { execFileSync } from "node:child_process";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNewRun, fillGaps } from "@/lib/agent/pipeline";
import { decisionsFor } from "@/lib/decisions";
import { applyAction } from "@/lib/outreach/actions";
import { defaultSettings } from "@/lib/outreach/policy";
import { startOutreach, tick } from "@/lib/outreach/runner";
import { applyProductionReply } from "@/lib/production/runner";
import { getRun } from "@/lib/store";
import { directUrl, ffmpeg, setVideoWatcherForTests, videoLinkIn, watchFile } from "@/lib/video";
import { publicUrl } from "@/lib/video/fetch";

beforeEach(async () => {
  process.env.NABLOKI_DATA_DIR = await mkdtemp(path.join(tmpdir(), "nabloki-video-"));
  process.env.NABLOKI_DEMO = "1";
  process.env.NABLOKI_DEMO_DELAY_MS = "0";
  process.env.NABLOKI_DEMO_DAY_MS = "150";
  process.env.NABLOKI_DEMO_HOUR_MS = "40";
});
afterEach(() => setVideoWatcherForTests(null));

describe("finding and fetching a video safely", () => {
  it("recognises video links and turns shares into files", () => {
    expect(videoLinkIn("Szkic: https://drive.google.com/file/d/abc123/view?usp=sharing #reklama")).toBe("https://drive.google.com/file/d/abc123/view?usp=sharing");
    expect(videoLinkIn("https://cdn.example.com/draft.mp4.")).toBe("https://cdn.example.com/draft.mp4");
    expect(videoLinkIn("Tekst bez linku")).toBeNull();
    expect(directUrl("https://drive.google.com/file/d/abc123/view")).toBe("https://drive.google.com/uc?export=download&id=abc123");
    expect(directUrl("https://www.dropbox.com/s/x/film.mp4?dl=0")).toContain("dl=1");
  });

  it("never downloads from the server's own network", async () => {
    expect(await publicUrl("http://example.com/a.mp4")).toBe(false);
    expect(await publicUrl("https://127.0.0.1/a.mp4")).toBe(false);
    expect(await publicUrl("https://10.0.0.5/a.mp4")).toBe(false);
    expect(await publicUrl("https://169.254.169.254/latest/meta-data")).toBe(false);
    expect(await publicUrl("https://[::1]/a.mp4")).toBe(false);
    expect(await publicUrl("https://user:pw@8.8.8.8/a.mp4")).toBe(false);
    expect(await publicUrl("https://8.8.8.8/a.mp4")).toBe(true);
  });

  it("takes evenly spaced frames from a real video file", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "nabloki-vf-"));
    const file = path.join(dir, "v.mp4");
    // The same ffmpeg the app uses (bundled), so the test needs nothing installed on the machine.
    execFileSync(ffmpeg(), ["-v", "error", "-f", "lavfi", "-i", "testsrc=duration=4:size=320x240:rate=10", "-pix_fmt", "yuv420p", "-y", file]);
    const w = await watchFile(file, dir, "pl");
    expect(w.ok).toBe(true);
    if (!w.ok) return;
    expect(w.duration).toBeCloseTo(4, 0);
    expect(w.frames).toHaveLength(8);
    expect(w.frames[0].at).toBeGreaterThan(0);
    expect(w.frames.at(-1)!.at).toBeLessThan(4);
    expect(Buffer.from(w.frames[0].data, "base64").subarray(0, 2).toString("hex")).toBe("ffd8"); // a JPEG
    expect(w.transcript).toBeNull(); // no speech-to-text key
  }, 30000);
});

describe("a video draft is watched, not only read", () => {
  it("the agent finds the missing ad label at a moment, asks for it, and the card says where to look", async () => {
    const created = await createNewRun({ url: "https://example.com", brief: "", locale: "pl" });
    await fillGaps(created.id);
    const base = (await getRun(created.id))!;
    await startOutreach(base.id, [base.creators[0].id], { ...defaultSettings({ brand: base.brand!, currency: "PLN", locale: "pl" }), vetoHours: 0, autonomy: { first: "auto", followUp: "auto", reply: "auto" } });
    const deal = { id: await toContent(base.id) };
    const watchedUrls: string[] = [];
    setVideoWatcherForTests(async (url) => {
      watchedUrls.push(url);
      return { ok: true, url, duration: 30, frames: [{ at: 3.5, data: "AA==" }, { at: 26, data: "AA==" }], transcript: null };
    });
    await applyProductionReply(base.id, deal!.id, { kind: "draft_submission", submission: "Mój film: https://cdn.example.com/film.mp4", address: null, postingDate: null, visitSlot: null, publishedUrl: null, stats: null, reply: null }, "Mój film");
    expect(watchedUrls).toEqual(["https://cdn.example.com/film.mp4"]);
    const p = (await getRun(base.id))!.outreach!.deals.find((d) => d.id === deal!.id)!.production!;
    const review = p.reviews.at(-1)!;
    expect(review.video).toMatchObject({ watched: true, heard: false, findings: [expect.objectContaining({ at: 3.5 }), expect.objectContaining({ at: 26, issue: expect.stringMatching(/kodu/) })] });
    expect(review.verdict).toBe("changes");
    expect(review.issues.join(" ")).toMatch(/^0:03: Brak oznaczenia reklamy/);
  }, 30000);

  it("a social post can't be downloaded: never approved by the agent, the person gets a card to watch it", async () => {
    const created = await createNewRun({ url: "https://example.com", brief: "", locale: "pl" });
    await fillGaps(created.id);
    const base = (await getRun(created.id))!;
    await startOutreach(base.id, [base.creators[0].id], { ...defaultSettings({ brand: base.brand!, currency: "PLN", locale: "pl" }), vetoHours: 0, autonomy: { first: "auto", followUp: "auto", reply: "auto" } });
    const dealId = await toContent(base.id);
    await applyProductionReply(base.id, dealId, { kind: "draft_submission", submission: "https://www.tiktok.com/@ola/video/123", address: null, postingDate: null, visitSlot: null, publishedUrl: null, stats: null, reply: null }, "link");
    const run = (await getRun(base.id))!;
    const p = run.outreach!.deals.find((d) => d.id === dealId)!.production!;
    expect(p.reviews.at(-1)).toMatchObject({ verdict: "escalate", video: { watched: false, reason: "unsupported_site" } });
    expect(p.task?.kind).toBe("review_content");
    const card = decisionsFor(run, { locale: "pl" }).find((x) => x.kind === "content")!;
    expect(card.summary).toMatch(/agent nie mógł go obejrzeć \(to link do serwisu społecznościowego/);
  }, 30000);
});

async function toContent(runId: string) {
  const end = Date.now() + 15000;
  while (Date.now() < end) {
    await tick(runId);
    for (const d of (await getRun(runId))!.outreach!.deals) {
      if (d.escalation?.reason === "agreement" && !d.production) await applyAction(runId, { action: "resolve", dealId: d.id, decision: "send", agreed: true }, "boss@x.pl");
      if (d.production?.task?.kind === "approve_contract") await applyAction(runId, { action: "approve_contract", dealId: d.id }, "boss@x.pl");
      if (d.production?.stage === "content") return d.id;
    }
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error("never reached the content stage");
}
