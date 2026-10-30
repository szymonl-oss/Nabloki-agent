// Minimal Shopify Admin GraphQL client: discount codes and draft orders for product seeding.
const API_VERSION = "2025-07";

/** A client's store: its myshopify domain and an Admin API token from a custom app. */
export type ShopifyAccount = { domain: string; token: string };

export function envShopifyAccount(): ShopifyAccount | null {
  return process.env.SHOPIFY_STORE_DOMAIN && process.env.SHOPIFY_ADMIN_TOKEN ? { domain: process.env.SHOPIFY_STORE_DOMAIN, token: process.env.SHOPIFY_ADMIN_TOKEN } : null;
}

export const shopifyConfigured = () => envShopifyAccount() !== null;

async function gql<T>(account: ShopifyAccount | null, query: string, variables: Record<string, unknown>): Promise<T> {
  if (!account) throw new Error("shopify_not_configured");
  const res = await fetch(`https://${account.domain}/admin/api/${API_VERSION}/graphql.json`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": account.token },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Shopify ${res.status}`);
  const json = (await res.json()) as { data?: T; errors?: { message: string }[] };
  if (json.errors?.length) throw new Error(json.errors.map((e) => e.message).join("; "));
  return json.data!;
}

export async function createDiscountCode(code: string, percent: number, title: string, account: ShopifyAccount | null = envShopifyAccount()) {
  const data = await gql<{ discountCodeBasicCreate: { userErrors: { message: string }[] } }>(
    account,
    `mutation($d: DiscountCodeBasicInput!) { discountCodeBasicCreate(basicCodeDiscount: $d) { codeDiscountNode { id } userErrors { message } } }`,
    {
      d: {
        title,
        code,
        startsAt: new Date().toISOString(),
        customerSelection: { all: true },
        customerGets: { value: { percentage: percent / 100 }, items: { all: true } },
      },
    },
  );
  const errors = data.discountCodeBasicCreate.userErrors;
  if (errors.length) throw new Error(errors.map((e) => e.message).join("; "));
}

/** A 100%-off draft order; the address goes in the note for the team to confirm before completing it. */
export async function createSeedingDraftOrder(variantIds: string[], note: string, account: ShopifyAccount | null = envShopifyAccount()): Promise<string> {
  const data = await gql<{ draftOrderCreate: { draftOrder: { name: string } | null; userErrors: { message: string }[] } }>(
    account,
    `mutation($i: DraftOrderInput!) { draftOrderCreate(input: $i) { draftOrder { name } userErrors { message } } }`,
    {
      i: {
        note,
        tags: ["influencer-seeding", "nabloki"],
        lineItems: variantIds.map((id) => ({ variantId: id.startsWith("gid://") ? id : `gid://shopify/ProductVariant/${id}`, quantity: 1 })),
        appliedDiscount: { value: 100, valueType: "PERCENTAGE", title: "Influencer seeding" },
      },
    },
  );
  const errors = data.draftOrderCreate.userErrors;
  if (errors.length || !data.draftOrderCreate.draftOrder) throw new Error(errors.map((e) => e.message).join("; ") || "draft order failed");
  return data.draftOrderCreate.draftOrder.name;
}

/** Orders that used a discount code since a date: count and total revenue. */
export async function salesForCode(code: string, since: Date, account: ShopifyAccount | null = envShopifyAccount()): Promise<{ orders: number; revenue: number; currency: string | null }> {
  const data = await gql<{
    orders: { nodes: { totalPriceSet: { shopMoney: { amount: string; currencyCode: string } } }[] };
  }>(
    account,
    `query($q: String!) { orders(first: 250, query: $q) { nodes { totalPriceSet { shopMoney { amount currencyCode } } } } }`,
    { q: `discount_code:${code} created_at:>=${since.toISOString().slice(0, 10)}` },
  );
  const nodes = data.orders.nodes;
  return {
    orders: nodes.length,
    revenue: Math.round(nodes.reduce((a, n) => a + Number(n.totalPriceSet.shopMoney.amount), 0) * 100) / 100,
    currency: nodes[0]?.totalPriceSet.shopMoney.currencyCode ?? null,
  };
}

/** Checks a store before it's saved; returns the shop's name. */
export async function verifyShopify(account: ShopifyAccount) {
  const data = await gql<{ shop: { name: string } }>(account, `query { shop { name } }`, {});
  return data.shop.name;
}
