import { mkdtemp } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { GET as billingRoute } from "@/app/api/billing/route";
import { ApiDirectError, apiDirect, countFrom, forgetProfile, socialProfile, socialUsage, TTL, type SocialPost } from "@/lib/agent/apidirect";
import { createNewRun, fillGaps } from "@/lib/agent/pipeline";
import type { CreatorDraft } from "@/lib/agent/schemas";
import { median, profileMetrics, redFlags, tierFromFollowers } from "@/lib/agent/socialMetrics";
import { verifyCreators } from "@/lib/agent/verify";
import { socialTools } from "@/lib/agent/claude-engine";
import { createSession, register, SESSION_COOKIE } from "@/lib/auth";
import { kvGet } from "@/lib/kv";
import { demoOutreachEngine } from "@/lib/outreach/engine";
import { defaultSettings } from "@/lib/outreach/policy";
import { setMailerForTests, setOutreachEngineForTests, startOutreach, tick } from "@/lib/outreach/runner";
import { getRun, updateRun } from "@/lib/store";
import { defaultProductionSettings } from "@/lib/production/policy";
import type { Production } from "@/lib/production/schemas";
import { hasDisclosure, resultsStep } from "@/lib/results/runner";

// A stand-in for API Direct: canned answers per path, and a log of what was asked.
let server: Server;
const calls: { path: string; query: URLSearchParams; key: string | undefined }[] = [];
let answers: Record<string, (q: URLSearchParams) => { status: number; body: unknown }> = {};

const NOW = Date.parse("2026-10-30T12:00:00Z");
const day = (d: number) => new Date(NOW - d * 86_400_000).toISOString().replace("T", " ").slice(0, 19);
const igPosts = (likes: number, views: number | null = null) =>
  Array.from({ length: 12 }, (_, i) => ({ url: `https://instagram.com/p/${i}`, author: "ola", date: day(i * 3 + 1), likes, comments: 10, views, snippet: "post", hashtags: [], mentions: [] }));

beforeAll(async () => {
  server = createServer((req, res) => {
    const url = new URL(req.url!, "http://x");
    calls.push({ path: url.pathname, query: url.searchParams, key: req.headers["x-api-key"] as string | undefined });
    const answer = answers[url.pathname]?.(url.searchParams) ?? { status: 404, body: { error: "Not found", code: "not_found" } };
    res.statusCode = answer.status;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(answer.body));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  process.env.APIDIRECT_API_BASE = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => server.close());

beforeEach(async () => {
  process.env.NABLOKI_DATA_DIR = await mkdtemp(path.join(tmpdir(), "nabloki-apidirect-"));
  process.env.APIDIRECT_API_KEY = "test-key";
  process.env.APIDIRECT_RETRY_MS = "1";
  delete process.env.APIDIRECT_MONTHLY_REQUESTS;
  delete process.env.YOUTUBE_API_KEY;
  delete process.env.STRIPE_SECRET_KEY;
  calls.length = 0;
  answers = {
    "/v1/instagram/user": (q) =>
      q.get("url")?.includes("/ghost")
        ? { status: 404, body: { error: "User not found", code: "not_found" } }
        : q.get("url")?.includes("/down")
          ? { status: 502, body: { error: "Upstream", code: "upstream_error" } }
          : { status: 200, body: { user: { username: "ola", full_name: "Ola", follower_count: 48_000, media_count: 300, is_verified: false, is_private: false, public_email: "Ola@Studio.pl", account_based_in: "Poland", is_ai_generated_profile: false, biography: "skincare", url: "https://instagram.com/ola" } } },
    "/v1/instagram/user/posts": () => ({ status: 200, body: { posts: igPosts(1500, 20_000), pages: 1, count: 12 } }),
  };
});

const draft = (over: Partial<CreatorDraft> = {}): CreatorDraft => ({
  name: "Ola",
  profiles: [{ platform: "instagram", url: "https://instagram.com/ola", handle: "@ola", followers: 900_000, avgViews: 1 }],
  country: "PL",
  language: "pl",
  niche: "skincare",
  tier: "macro",
  evidence: [],
  whyFit: "fits",
  estimatedRate: null,
  risks: [],
  fitScore: 80,
  ...over,
});

describe("API Direct client", () => {
  it("sends the key, caches answers and remembers what doesn't exist", async () => {
    expect((await socialProfile("instagram", "https://instagram.com/ola"))!).toMatchObject({ followers: 48_000, email: "ola@studio.pl", country: "Poland" });
    expect(calls[0]).toMatchObject({ path: "/v1/instagram/user", key: "test-key" });
    await socialProfile("instagram", "https://instagram.com/ola");
    expect(calls).toHaveLength(1);

    expect(await socialProfile("instagram", "https://instagram.com/ghost")).toBeNull();
    expect(await socialProfile("instagram", "https://instagram.com/ghost")).toBeNull();
    expect(calls).toHaveLength(2);

    await forgetProfile("https://instagram.com/ola");
    await socialProfile("instagram", "https://instagram.com/ola");
    expect(calls).toHaveLength(3);
  });

  it("retries transient errors, not the others, and counts only successes", async () => {
    let n = 0;
    answers["/v1/tiktok/user"] = () => (++n < 3 ? { status: 502, body: { error: "x", code: "upstream_error" } } : { status: 200, body: { user: { username: "kasia", followers: 1200 } } });
    expect(await socialProfile("tiktok", "https://www.tiktok.com/@kasia")).toMatchObject({ followers: 1200, handle: "@kasia" });
    expect(n).toBe(3);

    answers["/v1/youtube/channel"] = () => ({ status: 401, body: { error: "bad key", code: "invalid_api_key" } });
    const before = calls.length;
    await expect(socialProfile("youtube", "https://youtube.com/@x")).rejects.toMatchObject({ code: "invalid_api_key" });
    expect(calls.length - before).toBe(1);
    expect((await socialUsage(null)).used).toBe(1);
  });

  it("stops at the monthly allowance and falls back", async () => {
    process.env.APIDIRECT_MONTHLY_REQUESTS = "2";
    answers["/v1/x"] = () => ({ status: 200, body: { ok: true } });
    await apiDirect("/v1/x", { a: 1 }, { ttl: TTL.post, workspaceId: "ws1" });
    await apiDirect("/v1/x", { a: 2 }, { ttl: TTL.post, workspaceId: "ws1" });
    await expect(apiDirect("/v1/x", { a: 3 }, { ttl: TTL.post, workspaceId: "ws1" })).rejects.toBeInstanceOf(ApiDirectError);
    // Cached answers are free, even over the limit.
    expect(await apiDirect("/v1/x", { a: 1 }, { ttl: TTL.post, workspaceId: "ws1" })).toEqual({ ok: true });
    expect(await socialUsage("ws1")).toMatchObject({ used: 2, limit: 2 });
    expect((await kvGet<{ notified: boolean }>("apidirectUsage", `ws1:${new Date().toISOString().slice(0, 7)}`))!.notified).toBe(true);
    // Other agencies have their own allowance.
    expect(await apiDirect("/v1/x", { a: 4 }, { ttl: TTL.post, workspaceId: "ws2" })).toEqual({ ok: true });
  });
});

// The API's raw posts as the client normalises them.
const asPosts = (raw: ReturnType<typeof igPosts>): SocialPost[] => raw.map((p) => ({ ...p, shares: null, caption: p.snippet, paidPartnership: null }));

describe("social metrics", () => {
  const profile = { platform: "instagram" as const, url: "", handle: "@ola", name: "Ola", followers: 50_000, posts: 10, verified: false, private: false, aiGenerated: false, country: "Poland", email: null, bio: "", totalViews: null };
  it("medians, engagement and activity from the newest posts", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    const m = profileMetrics(profile, asPosts(igPosts(990, null).slice(0, 4)), NOW);
    expect(m).toMatchObject({ avgViews: null, engagementRate: 0.02, postsLast30d: 4 });
    expect(countFrom("16.9M")).toBe(16_900_000);
    expect(countFrom("7,8K")).toBe(7800);
    expect(tierFromFollowers(9_999)).toBe("nano");
    expect(tierFromFollowers(250_000)).toBe("mid");
  });
  it("flags what looks off, in the campaign's language", () => {
    const quiet = profileMetrics({ ...profile, followers: 200_000 }, asPosts([{ ...igPosts(100)[0], date: day(90) }]), NOW);
    const flags = redFlags(quiet, { ...profile, private: true, country: "Brazil" }, { market: "PL", locale: "pl", now: NOW });
    expect(flags.join(" | ")).toMatch(/prywatne.*60 dni.*niskie zaangażowanie.*innego kraju \(Brazil\)/);
    expect(redFlags(profileMetrics(profile, asPosts(igPosts(2000)), NOW), profile, { market: "PL", now: NOW })).toEqual([]);
  });
});

describe("creator verification", () => {
  it("real numbers, corrected tier and risks; made-up profiles dropped; outages tolerated", async () => {
    const out = await verifyCreators(
      [
        draft(),
        draft({ name: "Ghost", profiles: [{ platform: "instagram", url: "https://instagram.com/ghost", handle: null, followers: 10_000, avgViews: null }] }),
        draft({ name: "Down", profiles: [{ platform: "instagram", url: "https://instagram.com/down", handle: null, followers: 10_000, avgViews: null }] }),
      ],
      new Set(),
      { workspaceId: "ws1", market: "PL", locale: "pl" },
    );
    expect(out.map((c) => c.name)).toEqual(["Ola", "Down"]);
    const ola = out.find((c) => c.name === "Ola")!;
    expect(ola).toMatchObject({ tier: "micro", metricsSource: "social_api" });
    expect(ola.profiles[0]).toMatchObject({ followers: 48_000, avgViews: 20_000, verified: true, country: "Poland" });
    expect(ola.profiles[0].engagementRate).toBeCloseTo(1510 / 48_000, 4);
    expect(out.find((c) => c.name === "Down")!).toMatchObject({ metricsSource: "estimate", profiles: [{ verified: false }] });
  });

  it("without a key nothing is called; demo campaigns never call", async () => {
    delete process.env.APIDIRECT_API_KEY;
    const out = await verifyCreators([draft()], new Set());
    expect(out[0]).toMatchObject({ metricsSource: "estimate", tier: "macro" });
    process.env.APIDIRECT_API_KEY = "test-key";
    process.env.NABLOKI_DEMO = "1";
    process.env.NABLOKI_DEMO_DELAY_MS = "0";
    const run = await createNewRun({ url: "https://lumi.pl", brief: "", locale: "pl" });
    await fillGaps(run.id);
    expect(calls).toHaveLength(0);
  });

  it("the billing page shows the month's usage", async () => {
    process.env.ADMIN_EMAIL = "boss@agency.pl";
    const boss = await register({ email: "boss@agency.pl", password: "correct horse battery", name: "Boss", invite: null });
    await verifyCreators([draft()], new Set(), { workspaceId: boss.workspaceId });
    const res = await billingRoute(new Request("http://localhost/api/billing", { headers: { cookie: `${SESSION_COOKIE}=${await createSession(boss)}` } }));
    expect((await res.json()).social).toMatchObject({ used: 2, enabled: true, limit: null });
  });
});

describe("agent tools", () => {
  const run = async (tools: ReturnType<typeof socialTools>, name: string, input: object) => JSON.parse(await (tools.find((t) => t.name === name) as unknown as { run: (i: object) => Promise<string> }).run(input));

  it("searches posts and creators, checks profiles, and stops at its budget", async () => {
    answers["/v1/tiktok/videos"] = (q) => ({ status: 200, body: { videos: [{ url: "https://www.tiktok.com/@kasia/video/1", author: "kasia", play_count: 9000, likes: 800, comments: 12, date: day(2), title: `spf ${q.get("region")}` }] } });
    answers["/v1/instagram/users"] = () => ({ status: 200, body: { users: [{ username: "ola", full_name: "Ola", is_verified: false, url: "https://instagram.com/ola" }] } });
    const tools = socialTools({ workspaceId: "ws1", market: "PL" }, 4);
    expect(tools.map((t) => t.name)).toEqual(["social_search_creators", "social_search_posts", "social_profile_stats"]);

    expect(await run(tools, "social_search_posts", { platform: "tiktok", query: "krem spf" })).toEqual([expect.objectContaining({ author: "kasia", views: 9000, caption: "spf pl" })]);
    expect(await run(tools, "social_search_creators", { platform: "instagram", query: "skincare" })).toEqual([expect.objectContaining({ handle: "@ola", url: "https://instagram.com/ola" })]);
    const stats = await run(tools, "social_profile_stats", { platform: "instagram", handleOrUrl: "@ola" });
    expect(stats).toMatchObject({ followers: 48_000, medianViews: 20_000, warnings: [] });
    // The model never gets personal contact data from the tools.
    expect(JSON.stringify(stats)).not.toContain("studio.pl");
    expect(await run(tools, "social_profile_stats", { platform: "instagram", handleOrUrl: "https://instagram.com/ghost" })).toMatchObject({ error: "not_found" });
    expect(await run(tools, "social_profile_stats", { platform: "instagram", handleOrUrl: "@ola" })).toMatchObject({ error: "budget" });
  });

  it("no key, no tools", () => {
    delete process.env.APIDIRECT_API_KEY;
    expect(socialTools({})).toEqual([]);
  });
});

describe("contact from the creator's own profile", () => {
  it("uses the email published on Instagram before searching the web", async () => {
    process.env.NABLOKI_DEMO = "1";
    process.env.NABLOKI_DEMO_DELAY_MS = "0";
    const created = await createNewRun({ url: "https://lumi.pl", brief: "", locale: "pl" });
    await fillGaps(created.id);
    // A real campaign whose first two creators are on Instagram.
    await updateRun(created.id, (r) => {
      r.demo = false;
      r.creators[0].profiles = [{ platform: "instagram", url: "https://instagram.com/ola", handle: "@ola", followers: null, avgViews: null, verified: true }];
      r.creators[1].profiles = [{ platform: "instagram", url: "https://instagram.com/ghost", handle: "@ghost", followers: null, avgViews: null, verified: true }];
    });
    const run = (await getRun(created.id))!;
    const searched: string[] = [];
    setOutreachEngineForTests({ ...demoOutreachEngine, findContact: async (ctx) => (searched.push(ctx.creator.name), { email: null, sourceUrl: null }) });
    setMailerForTests({ send: async () => ({ messageId: "<t@x>" }), fetch: async () => [] });
    try {
      await startOutreach(run.id, [run.creators[0].id, run.creators[1].id], defaultSettings({ brand: run.brand!, currency: "PLN", locale: "pl" }));
      await tick(run.id);
    } finally {
      setOutreachEngineForTests(null);
      setMailerForTests(null);
    }
    const deals = (await getRun(run.id))!.outreach!.deals;
    const ola = deals.find((d) => d.creatorId === run.creators[0].id)!;
    expect(ola).toMatchObject({ email: "ola@studio.pl", emailSource: "https://instagram.com/ola", status: "ready" });
    expect(ola.messages[0].body).toContain("publicznie podany na instagram.com");
    // No email on the profile: the usual web search runs.
    expect(searched).toEqual([run.creators[1].name]);
  });
});

describe("results after publication", () => {
  const stamp = (msAgo: number) => new Date(Date.now() - msAgo).toISOString().replace("T", " ").slice(0, 19);
  const production = (over: Partial<Production>): Production => ({
    stage: "published",
    address: "ul. Kwiatowa 5",
    postingDate: null,
    contract: { text: "umowa", status: "accepted" },
    shipping: { status: "shipped", orderRef: null },
    discount: { code: "OLA15", percent: 15, source: "local" },
    brief: { text: "brief", sentAt: null },
    draftDueAt: null,
    publishDueAt: new Date().toISOString(),
    remindersSent: 0,
    reviews: [{ id: "r1", at: new Date(Date.now() - 2 * 86_400_000).toISOString(), submission: "szkic", verdict: "approve", issues: [], feedback: "ok" }],
    publishedUrl: "https://www.instagram.com/p/ABC/",
    task: null,
    ...over,
  });

  async function realCampaign(p: Production) {
    process.env.NABLOKI_DEMO = "1";
    process.env.NABLOKI_DEMO_DELAY_MS = "0";
    const created = await createNewRun({ url: "https://lumi.pl", brief: "", locale: "pl" });
    await fillGaps(created.id);
    const base = (await getRun(created.id))!;
    setMailerForTests({ send: async () => ({ messageId: "<t@x>" }), fetch: async () => [] });
    await updateRun(created.id, (r) => (r.demo = false));
    await startOutreach(created.id, [base.creators[0].id], defaultSettings({ brand: base.brand!, currency: "PLN", locale: "pl" }));
    setMailerForTests(null);
    await updateRun(created.id, (r) => {
      r.creators[0].profiles = [{ platform: "instagram", url: "https://instagram.com/ola", handle: "@ola", followers: null, avgViews: null, verified: true }];
      r.outreach!.settings.production = defaultProductionSettings({ brand: r.brand!, locale: "pl" });
      Object.assign(r.outreach!.deals[0], { status: "agreed", email: "ola@studio.pl", agreedRate: { amount: 1500, currency: "PLN" }, messages: [], production: p });
    });
    return (await getRun(created.id))!;
  }
  const dealOf = async (id: string) => (await getRun(id))!.outreach!.deals[0];

  it("knows an ad label when it sees one", () => {
    expect(hasDisclosure({ paidPartnership: true, caption: "", hashtags: [] }, ["#reklama"])).toBe(true);
    expect(hasDisclosure({ paidPartnership: false, caption: "Super krem #Reklama", hashtags: [] }, ["#reklama"])).toBe(true);
    expect(hasDisclosure({ paidPartnership: null, caption: "Super krem", hashtags: ["reklama"] }, ["#reklama"])).toBe(true);
    expect(hasDisclosure({ paidPartnership: false, caption: "Super krem", hashtags: [] }, ["#reklama"])).toBe(false);
  });

  it("flags a post without the ad label, then takes stats from the platform instead of asking the creator", async () => {
    answers["/v1/instagram/post"] = () => ({ status: 200, body: { post: { url: "https://www.instagram.com/p/ABC/", likes: 900, comments: 40, views: 30_000, snippet: "Kocham ten krem, kod OLA15", hashtags: [], is_paid_partnership: false } } });
    answers["/v1/instagram/post/comments"] = () => ({ status: 200, body: { comments: [{ text: "super" }] } });
    const run = await realCampaign(production({}));
    await resultsStep(run.id);
    let deal = await dealOf(run.id);
    expect(deal.production!.task).toMatchObject({ kind: "disclosure_missing", note: expect.stringContaining("#reklama") });

    // A week and a bit later: checkpoints 1 and 7, then the stats step.
    await updateRun(run.id, (r) => (r.outreach!.deals[0].production!.results!.publishedAt = new Date(Date.now() - 8 * 86_400_000).toISOString()));
    for (let i = 0; i < 4; i++) await resultsStep(run.id);
    deal = await dealOf(run.id);
    expect(deal.production!.results!.snapshots.filter((x) => x.source === "instagram")).toEqual([
      expect.objectContaining({ views: 30_000, likes: 900, comments: 40 }),
      expect.objectContaining({ views: 30_000 }),
    ]);
    expect(deal.messages.some((m) => m.kind === "stats_request")).toBe(false);
    expect(calls.some((c) => c.path === "/v1/instagram/post/comments")).toBe(true);
  });

  it("notices a post the creator didn't report, once a day", async () => {
    answers["/v1/instagram/user/posts"] = () => ({
      status: 200,
      body: {
        posts: [
          { url: "https://www.instagram.com/p/OLD/", date: stamp(5 * 86_400_000), snippet: "stary post z kodem OLA15", likes: 1, comments: 0 },
          { url: "https://www.instagram.com/p/NEW/", date: stamp(3_600_000), snippet: "Mój poranny krem, kod ola15 na -15%", likes: 10, comments: 1 },
        ],
      },
    });
    const run = await realCampaign(production({ stage: "approved", publishedUrl: null }));
    await resultsStep(run.id);
    const deal = await dealOf(run.id);
    expect(deal.production).toMatchObject({ stage: "published", publishedUrl: "https://www.instagram.com/p/NEW/" });
    expect((await getRun(run.id))!.outreach!.events.at(-1)).toMatchObject({ kind: "published", detail: expect.stringContaining("wykryte automatycznie") });

    // Not published yet elsewhere: the next look waits a day.
    const other = await realCampaign(production({ stage: "approved", publishedUrl: null, discount: { code: "NIEMA", percent: 10, source: "local" } }));
    answers["/v1/instagram/user/posts"] = () => ({ status: 200, body: { posts: [] } });
    await resultsStep(other.id);
    const before = calls.length;
    await resultsStep(other.id);
    expect(calls.length).toBe(before);
    expect((await dealOf(other.id)).production!.stage).toBe("approved");
  });
});
