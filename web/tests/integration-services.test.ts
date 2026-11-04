// Real mail libraries against a local SMTP server and a raw email; Shopify and
// YouTube requests checked against the APIs' documented shapes.
import type { AddressInfo } from "node:net";
import { SMTPServer } from "smtp-server";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

// IMAP client stand-in that serves one raw email, so the real mailparser runs.
const imapCalls: { search?: unknown } = {};
const rawReply = [
  "From: Ola <Ola@Creator.pl>",
  "To: collabs@brand.pl",
  "Subject: Re: Współpraca",
  "Message-ID: <reply-1@creator.pl>",
  "In-Reply-To: <out-1@brand.pl>",
  "References: <out-0@brand.pl> <out-1@brand.pl>",
  "Date: Thu, 29 Oct 2026 10:00:00 +0000",
  'Content-Type: text/plain; charset="utf-8"',
  "Content-Transfer-Encoding: 8bit",
  "",
  "Hej! Moja stawka to 2500 zł za rolkę.",
  "",
].join("\r\n");
vi.mock("imapflow", () => ({
  ImapFlow: class {
    async connect() {}
    async getMailboxLock() {
      return { release() {} };
    }
    async search(q: unknown) {
      imapCalls.search = q;
      return [7];
    }
    async *fetch() {
      yield { source: Buffer.from(rawReply) };
    }
    async logout() {}
  },
}));

const { sendMail, fetchInbound } = await import("@/lib/outreach/mailer");
const shopify = await import("@/lib/production/shopify");
const youtube = await import("@/lib/agent/youtube");

describe("SMTP (nodemailer → local server)", () => {
  let server: SMTPServer;
  const received: { from?: string; to?: string[]; raw: string; user?: string }[] = [];

  beforeAll(async () => {
    server = new SMTPServer({
      secure: false,
      disabledCommands: ["STARTTLS"],
      allowInsecureAuth: true,
      onAuth(auth, _s, cb) {
        cb(null, { user: auth.username });
      },
      onData(stream, session, cb) {
        let raw = "";
        stream.on("data", (c) => (raw += c));
        stream.on("end", () => {
          received.push({ from: session.envelope.mailFrom ? session.envelope.mailFrom.address : undefined, to: session.envelope.rcptTo.map((r) => r.address), raw, user: String(session.user) });
          cb();
        });
      },
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const { port } = server.server.address() as AddressInfo;
    process.env.SMTP_HOST = "127.0.0.1";
    process.env.SMTP_PORT = String(port);
    process.env.SMTP_USER = "collabs@brand.pl";
    process.env.SMTP_PASS = "app-password";
  });
  afterAll(() => server.close());

  it("sends a threaded reply with the brand name as sender", async () => {
    const { messageId } = await sendMail({
      to: "ola@creator.pl",
      fromName: "Zespół Lumi",
      subject: "Re: Współpraca",
      text: "Dziękujemy! Nasz budżet to 2000 zł.",
      inReplyTo: "<reply-1@creator.pl>",
      references: ["<out-1@brand.pl>", "<reply-1@creator.pl>"],
    });
    expect(messageId).toMatch(/^<.+@.+>$/);
    const mail = received.at(-1)!;
    expect(mail.user).toBe("collabs@brand.pl");
    expect(mail.to).toEqual(["ola@creator.pl"]);
    expect(mail.raw).toMatch(/^From: =\?UTF-8\?Q\?Zesp=C3=B3=C5=82_Lumi\?= <collabs@brand\.pl>/m);
    expect(mail.raw).toMatch(/^In-Reply-To: <reply-1@creator\.pl>/m);
    expect(mail.raw).toMatch(/^References: <out-1@brand\.pl> <reply-1@creator\.pl>/m);
    expect(mail.raw).toContain("Message-ID: " + messageId);
  });
});

describe("IMAP reading (real mailparser)", () => {
  it("searches only the deal senders since a date and parses threading headers", async () => {
    const since = new Date("2026-10-01T00:00:00Z");
    const mails = await fetchInbound(since, ["ola@creator.pl", "kasia@creator.pl"]);
    expect(imapCalls.search).toEqual({ since, or: [{ from: "ola@creator.pl" }, { from: "kasia@creator.pl" }] });
    expect(mails).toEqual([
      {
        from: "ola@creator.pl",
        subject: "Re: Współpraca",
        text: expect.stringContaining("Moja stawka to 2500 zł"),
        messageId: "<reply-1@creator.pl>",
        inReplyTo: "<out-1@brand.pl>",
        references: ["<out-0@brand.pl>", "<out-1@brand.pl>"],
        date: "2026-10-29T10:00:00.000Z",
        attachments: [],
      },
    ]);
  });
});

describe("Shopify Admin GraphQL", () => {
  const calls: { url: string; headers: Record<string, string>; body: { query: string; variables: Record<string, unknown> } }[] = [];
  const respond = (data: unknown) => new Response(JSON.stringify({ data }), { headers: { "content-type": "application/json" } });
  afterEach(() => vi.unstubAllGlobals());

  it("creates a percentage discount code, a 100%-off draft order and reads code sales", async () => {
    process.env.SHOPIFY_STORE_DOMAIN = "lumi.myshopify.com";
    process.env.SHOPIFY_ADMIN_TOKEN = "shpat_test";
    const queue = [
      respond({ discountCodeBasicCreate: { codeDiscountNode: { id: "gid://shopify/DiscountCodeNode/1" }, userErrors: [] } }),
      respond({ draftOrderCreate: { draftOrder: { name: "#D12" }, userErrors: [] } }),
      respond({ orders: { nodes: [{ totalPriceSet: { shopMoney: { amount: "199.90", currencyCode: "PLN" } } }, { totalPriceSet: { shopMoney: { amount: "89.10", currencyCode: "PLN" } } }] } }),
    ];
    vi.stubGlobal("fetch", async (url: string, init: { headers: Record<string, string>; body: string }) => {
      calls.push({ url, headers: init.headers, body: JSON.parse(init.body) });
      return queue.shift()!;
    });

    expect(shopify.shopifyConfigured()).toBe(true);
    await shopify.createDiscountCode("OLA15", 15, "Nabloki: Ola");
    expect(await shopify.createSeedingDraftOrder(["4455", "gid://shopify/ProductVariant/77"], "Ola\nul. Testowa 1")).toBe("#D12");
    expect(await shopify.salesForCode("OLA15", new Date("2026-10-20T12:00:00Z"))).toEqual({ orders: 2, revenue: 289, currency: "PLN" });

    expect(calls[0].url).toBe("https://lumi.myshopify.com/admin/api/2025-07/graphql.json");
    expect(calls[0].headers["X-Shopify-Access-Token"]).toBe("shpat_test");
    expect(calls[0].body.query).toContain("discountCodeBasicCreate");
    expect(calls[0].body.variables.d).toMatchObject({ code: "OLA15", customerGets: { value: { percentage: 0.15 }, items: { all: true } } });
    expect(calls[1].body.variables.i).toMatchObject({
      lineItems: [{ variantId: "gid://shopify/ProductVariant/4455", quantity: 1 }, { variantId: "gid://shopify/ProductVariant/77", quantity: 1 }],
      appliedDiscount: { value: 100, valueType: "PERCENTAGE" },
    });
    expect(calls[2].body.variables.q).toBe("discount_code:OLA15 created_at:>=2026-10-20");
  });

  it("surfaces Shopify userErrors as an error", async () => {
    vi.stubGlobal("fetch", async () => respond({ discountCodeBasicCreate: { codeDiscountNode: null, userErrors: [{ message: "Code must be unique" }] } }));
    await expect(shopify.createDiscountCode("OLA15", 15, "x")).rejects.toThrow("Code must be unique");
  });
});

describe("YouTube Data API", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("resolves channels by handle and reads video stats and comments", async () => {
    process.env.YOUTUBE_API_KEY = "yt-key";
    const urls: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      urls.push(url);
      const u = new URL(url);
      const body = u.pathname.endsWith("/channels")
        ? { items: [{ id: "UC1", snippet: { title: "Ola", customUrl: "@ola", country: "PL" }, statistics: { subscriberCount: "120000", videoCount: "100", viewCount: "5000000" } }] }
        : u.pathname.endsWith("/videos")
          ? { items: [{ statistics: { viewCount: "48200", likeCount: "3100", commentCount: "210" } }] }
          : { items: [{ snippet: { topLevelComment: { snippet: { textOriginal: "Super krem!" } } } }] };
      return new Response(JSON.stringify(body));
    });

    const ch = await youtube.channelFromUrl("https://www.youtube.com/@ola");
    expect(ch).toMatchObject({ handle: "@ola", subscribers: 120000, url: "https://www.youtube.com/@ola" });
    expect(await youtube.videoStatsFromUrl("https://youtu.be/abc123")).toEqual({ views: 48200, likes: 3100, comments: 210 });
    expect(await youtube.videoStatsFromUrl("https://www.youtube.com/shorts/xyz")).not.toBeNull();
    expect(await youtube.videoComments("https://www.youtube.com/watch?v=abc123")).toEqual(["Super krem!"]);

    const params = urls.map((x) => Object.fromEntries(new URL(x).searchParams));
    expect(params[0]).toMatchObject({ part: "snippet,statistics", forHandle: "@ola", key: "yt-key" });
    expect(params[1]).toMatchObject({ part: "statistics", id: "abc123" });
    expect(params[2]).toMatchObject({ id: "xyz" });
    expect(params[3]).toMatchObject({ part: "snippet", videoId: "abc123", order: "relevance" });
  });

  it("returns nothing (instead of throwing) without a key or on API errors", async () => {
    delete process.env.YOUTUBE_API_KEY;
    expect(await youtube.channelFromUrl("https://www.youtube.com/@ola")).toBeNull();
    process.env.YOUTUBE_API_KEY = "yt-key";
    vi.stubGlobal("fetch", async () => new Response("quota", { status: 403 }));
    expect(await youtube.videoStatsFromUrl("https://youtu.be/abc")).toBeNull();
  });
});
