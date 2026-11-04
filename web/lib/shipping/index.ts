// Shipping a product to a creator through a global carrier aggregator (EasyPost: many
// carriers in many countries). The agent prepares the parcel and the cheapest rate; a person
// clicks "Ship"; the tracking number goes to the creator and delivery is checked on its own.
// Without a connected shipping account the manual path stays as before.

export type ShipAddress = { name: string; street1: string; street2?: string; city: string; zip: string; state?: string; country: string; phone?: string; email?: string };
export type ShippingAccount = { provider: "easypost"; apiKey: string; from: ShipAddress; parcel?: { weightGrams: number; lengthCm: number; widthCm: number; heightCm: number } };
export type Quote = { shipmentId: string; rateId: string; amount: number; currency: string; carrier: string; service: string; to: ShipAddress };
export type Label = { trackingCode: string; labelUrl: string | null; trackingUrl: string | null };

export class ShippingError extends Error {}

const base = () => process.env.EASYPOST_API_URL || "https://api.easypost.com/v2";

async function call<T>(account: ShippingAccount, path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(`${base()}${path}`, {
    method: init.method ?? "GET",
    headers: { Authorization: `Basic ${Buffer.from(`${account.apiKey}:`).toString("base64")}`, "Content-Type": "application/json" },
    body: init.body ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(20_000),
  }).catch((err) => {
    throw new ShippingError(`network: ${(err as Error).message}`);
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: { message?: string } };
  if (!res.ok) throw new ShippingError(data.error?.message ?? `HTTP ${res.status}`);
  return data;
}

const ep = (a: ShipAddress) => ({ name: a.name, street1: a.street1, street2: a.street2, city: a.city, zip: a.zip, state: a.state, country: a.country, phone: a.phone, email: a.email });

/** Checks the key by validating the sender's address. */
export async function verifyShipping(account: ShippingAccount) {
  await call(account, "/addresses", { method: "POST", body: { address: ep(account.from) } });
  return account.from.name;
}

/** Prepares a shipment and picks the cheapest rate; nothing is bought yet. */
export async function quoteShipment(account: ShippingAccount, to: ShipAddress): Promise<Quote> {
  const p = account.parcel ?? { weightGrams: 500, lengthCm: 25, widthCm: 20, heightCm: 10 };
  const shipment = await call<{ id: string; rates: { id: string; rate: string; currency: string; carrier: string; service: string }[] }>(account, "/shipments", {
    method: "POST",
    body: {
      shipment: {
        to_address: ep(to),
        from_address: ep(account.from),
        // EasyPost takes inches and ounces.
        parcel: { length: +(p.lengthCm / 2.54).toFixed(1), width: +(p.widthCm / 2.54).toFixed(1), height: +(p.heightCm / 2.54).toFixed(1), weight: +(p.weightGrams / 28.35).toFixed(1) },
      },
    },
  });
  const cheapest = [...(shipment.rates ?? [])].sort((a, b) => Number(a.rate) - Number(b.rate))[0];
  if (!cheapest) throw new ShippingError("no_rates");
  return { shipmentId: shipment.id, rateId: cheapest.id, amount: Number(cheapest.rate), currency: cheapest.currency, carrier: cheapest.carrier, service: cheapest.service, to };
}

/** Buys the label for the quoted rate (this costs money: only after a person's click). */
export async function buyLabel(account: ShippingAccount, quote: Pick<Quote, "shipmentId" | "rateId">): Promise<Label> {
  const s = await call<{ tracking_code?: string; postage_label?: { label_url?: string }; tracker?: { public_url?: string } }>(account, `/shipments/${quote.shipmentId}/buy`, { method: "POST", body: { rate: { id: quote.rateId } } });
  if (!s.tracking_code) throw new ShippingError("no_tracking_code");
  return { trackingCode: s.tracking_code, labelUrl: s.postage_label?.label_url ?? null, trackingUrl: s.tracker?.public_url ?? null };
}

/** Where the parcel is: "delivered" ends it. */
export async function shipmentStatus(account: ShippingAccount, shipmentId: string) {
  const s = await call<{ status?: string; tracker?: { status?: string } }>(account, `/shipments/${shipmentId}`);
  return s.tracker?.status ?? s.status ?? "unknown";
}

/**
 * A free-text address ("Anna Kowalska, ul. Testowa 1/2, 00-001 Warszawa") split into fields for
 * the carrier. Best effort: the person sees the fields on the card before shipping.
 */
export function parseAddress(text: string, defaultCountry: string): ShipAddress | null {
  const parts = text
    .split(/\n|,/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length < 2) return null;
  const zipRe = /\b(\d{2}-\d{3}|\d{5}(?:-\d{4})?|\d{4}|[A-Z]\d[A-Z] ?\d[A-Z]\d|[A-Z]{1,2}\d[A-Z\d]? ?\d[A-Z]{2})\b/i;
  const zipIdx = parts.findIndex((p) => zipRe.test(p));
  const phone = parts.find((p) => /^\+?[\d\s()-]{7,}$/.test(p) && !zipRe.test(p.replace(/\s/g, "")));
  const countryPart = parts.at(-1)!;
  const country = /^[A-Za-z]{2}$/.test(countryPart) ? countryPart.toUpperCase() : (COUNTRY_NAMES[countryPart.toLowerCase()] ?? defaultCountry.toUpperCase());
  if (zipIdx < 0) return null;
  const zipLine = parts[zipIdx];
  const zip = zipLine.match(zipRe)![0];
  const city = zipLine.replace(zip, "").replace(/[,\s]+$/, "").trim() || parts[zipIdx + 1] || "";
  const street = parts.slice(1, zipIdx).find((p) => /\d/.test(p)) ?? parts[1];
  return { name: parts[0], street1: street, city, zip, country, ...(phone ? { phone } : {}) };
}

const COUNTRY_NAMES: Record<string, string> = {
  polska: "PL", poland: "PL", germany: "DE", deutschland: "DE", "united states": "US", usa: "US", "united kingdom": "GB", uk: "GB", france: "FR", spain: "ES", españa: "ES", italy: "IT", italia: "IT", canada: "CA", brasil: "BR", brazil: "BR", australia: "AU", netherlands: "NL", nederland: "NL",
};
