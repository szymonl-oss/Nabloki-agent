import { describe, expect, it } from "vitest";
import { defaultLookup, normalizeProfileUrl, verifyCreators } from "@/lib/agent/verify";
import type { CreatorDraft } from "@/lib/agent/schemas";

const draft = (over: Partial<CreatorDraft> = {}): CreatorDraft => ({
  name: "Ola",
  profiles: [{ platform: "tiktok", url: "https://www.tiktok.com/@ola", handle: "@ola", followers: 1000, avgViews: 500 }],
  country: "PL",
  language: "pl",
  niche: "skincare",
  tier: "micro",
  evidence: [{ url: "https://www.tiktok.com/@ola/video/1", description: "post" }],
  whyFit: "fits",
  estimatedRate: null,
  risks: [],
  fitScore: 80,
  ...over,
});

describe("normalizeProfileUrl", () => {
  it("accepts profile URLs on the platform's domain", () => {
    expect(normalizeProfileUrl("instagram", "https://instagram.com/ola/?hl=pl")).toBe("https://instagram.com/ola");
    expect(normalizeProfileUrl("x", "https://twitter.com/ola")).toBe("https://twitter.com/ola");
    expect(normalizeProfileUrl("tiktok", "https://m.tiktok.com/@ola")).toBe("https://www.tiktok.com/@ola");
  });

  it("rejects other domains, lookalikes and bare domains", () => {
    expect(normalizeProfileUrl("instagram", "https://example.com/ola")).toBeNull();
    expect(normalizeProfileUrl("instagram", "https://instagram.com.evil.io/ola")).toBeNull();
    expect(normalizeProfileUrl("youtube", "https://www.youtube.com/")).toBeNull();
    expect(normalizeProfileUrl("tiktok", "javascript:alert(1)")).toBeNull();
  });
});

describe("verifyCreators", () => {
  const unchecked = { lookup: async () => ({ status: "unknown" as const }) };

  it("drops creators with no valid profile and filters evidence links", async () => {
    const out = await verifyCreators(
      [
        draft(),
        draft({ name: "Fake", profiles: [{ platform: "instagram", url: "https://example.com/x", handle: null, followers: null, avgViews: null }] }),
        draft({ name: "Bad evidence", profiles: [{ platform: "x", url: "https://x.com/bad", handle: null, followers: null, avgViews: null }], evidence: [{ url: "not a url", description: "" }] }),
      ],
      new Set(),
      unchecked,
    );
    expect(out.map((c) => c.name)).toEqual(["Ola", "Bad evidence"]);
    expect(out[1].evidence).toEqual([]);
    expect(out[0].metricsSource).toBe("estimate");
  });

  it("deduplicates by name and profile URL, including already shown creators", async () => {
    const seen = new Set(["name:anna"]);
    const out = await verifyCreators(
      [draft(), draft({ name: "OLA" }), draft({ name: "Other", profiles: draft().profiles }), draft({ name: "Anna", profiles: [{ platform: "x", url: "https://x.com/anna", handle: null, followers: null, avgViews: null }] })],
      seen,
      unchecked,
    );
    expect(out.map((c) => c.name)).toEqual(["Ola"]);
  });

  it("replaces YouTube numbers with API data and drops channels the API can't find", async () => {
    process.env.YOUTUBE_API_KEY = "test";
    const lookup = async (url: string) =>
      url.includes("@real")
        ? { id: "UC1", title: "Real", handle: "@real", url: "https://www.youtube.com/@real", subscribers: 120000, videoCount: 100, viewCount: 5_000_000, country: "PL", description: "" }
        : null;
    const out = await verifyCreators(
      [
        draft({ name: "Real", profiles: [{ platform: "youtube", url: "https://youtube.com/@real", handle: "@real", followers: 999, avgViews: 1 }] }),
        draft({ name: "Ghost", profiles: [{ platform: "youtube", url: "https://youtube.com/@ghost", handle: "@ghost", followers: 50000, avgViews: 1 }] }),
      ],
      new Set(),
      { lookup: defaultLookup({}, lookup) },
    );
    expect(out).toHaveLength(1);
    expect(out[0].profiles[0]).toMatchObject({ followers: 120000, avgViews: 50000, verified: true });
    expect(out[0].metricsSource).toBe("youtube_api");
    delete process.env.YOUTUBE_API_KEY;
  });

  it("clamps fit scores and sorts best first", async () => {
    const out = await verifyCreators(
      [draft({ name: "A", fitScore: 140 }), draft({ name: "B", fitScore: 50, profiles: [{ platform: "x", url: "https://x.com/b", handle: null, followers: null, avgViews: null }] })],
      new Set(),
      unchecked,
    );
    expect(out.map((c) => [c.name, c.fitScore])).toEqual([["A", 100], ["B", 50]]);
  });
});
