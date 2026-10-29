// Minimal Shopify Admin GraphQL client: discount codes and draft orders for product seeding.
const API_VERSION = "2025-07";

export const shopifyConfigured = () => Boolean(process.env.SHOPIFY_STORE_DOMAIN && process.env.SHOPIFY_ADMIN_TOKEN);

async function gql<T>(query: string, variables: Record<string, unknown>): Promise<T> {
  const res = await fetch(`https://${process.env.SHOPIFY_STORE_DOMAIN}/admin/api/${API_VERSION}/graphql.json`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": process.env.SHOPIFY_ADMIN_TOKEN! },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Shopify ${res.status}`);
  const json = (await res.json()) as { data?: T; errors?: { message: string }[] };
  if (json.errors?.length) throw new Error(json.errors.map((e) => e.message).join("; "));
  return json.data!;
}

export async function createDiscountCode(code: string, percent: number, title: string) {
  const data = await gql<{ discountCodeBasicCreate: { userErrors: { message: string }[] } }>(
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
export async function createSeedingDraftOrder(variantIds: string[], note: string): Promise<string> {
  const data = await gql<{ draftOrderCreate: { draftOrder: { name: string } | null; userErrors: { message: string }[] } }>(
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
export async function salesForCode(code: string, since: Date): Promise<{ orders: number; revenue: number; currency: string | null }> {
  const data = await gql<{
    orders: { nodes: { totalPriceSet: { shopMoney: { amount: string; currencyCode: string } } }[] };
  }>(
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
