// Well-known creators often answer through a manager or a talent agency. The agent notices
// it (another address in the thread, or the words they use), writes to the manager from
// then on, and reads their rate card: from the email itself, or from a PDF media kit.
import { z } from "zod";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { countUsage, modelFor } from "./agent/llm";
import { pricedModel, withProvider } from "./agent/providers";
import { moneyIn } from "./outreach/guard";

export type RateCardItem = { format: string; amount: number; currency: string };

const CUE = /\b(manager\w*|management|menedżer\w*|menadżer\w*|agencj\w* (reprezentuj\w*|twórc\w*|talent\w*)|i represent|we represent|on behalf of|w imieniu|talent (agency|manager)|reprezentuj\w*|booking@|agent of)\b/i;
const FORMAT = /\b(reel\w*|rolk\w*|post\w*|stor(y|ies)|relacj\w*|tiktok\w*|video|wideo|film\w*|youtube|integracj\w*|shorts?|carousel|karuzel\w*|live|ugc)\b/i;

/**
 * Someone answers for the creator: a manager's words ("I represent…", "w imieniu…"), or just
 * another address replying in the thread. Either way we write back to that address.
 */
export function fromManager(input: { from: string | null | undefined; creatorEmail: string | null | undefined; text: string }) {
  const otherAddress = Boolean(input.from && input.creatorEmail && input.from.toLowerCase() !== input.creatorEmail.toLowerCase());
  const byWords = CUE.test(input.text.split(/\n>|\nOn .+ wrote:|\nW dniu .+ napisał/)[0]);
  return otherAddress || byWords ? { byWords, otherAddress } : null;
}

/** A rate card written in an email: one line per format with an amount ("Reel: 3 000 zł"). */
export function rateCardFromText(text: string, currency: string): RateCardItem[] {
  const out: RateCardItem[] = [];
  for (const line of text.split("\n")) {
    if (line.trim().startsWith(">") || !FORMAT.test(line)) continue;
    const m = moneyIn(line, currency)[0];
    if (!m) continue;
    const format = line.replace(m.text, "").replace(/[:\-–—•*|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
    out.push({ format: format || line.trim().slice(0, 60), amount: m.amount, currency: m.currency });
  }
  return out.slice(0, 12);
}

const cardSchema = z.object({ items: z.array(z.object({ format: z.string(), amount: z.number(), currency: z.string() })) });

let override: ((file: { type: string; data: string }) => Promise<RateCardItem[]>) | null = null;
export function setRateCardReaderForTests(fn: typeof override) {
  override = fn;
}

/** A media kit (PDF or image): the model reads the prices as printed; code keeps only sane ones. */
export async function rateCardFromFile(file: { type: string; data: string }): Promise<RateCardItem[]> {
  const items = override
    ? await override(file)
    : await (async () => {
        const doc =
          file.type === "application/pdf"
            ? ({ type: "document", source: { type: "base64", media_type: "application/pdf", data: file.data } } as const)
            : ({ type: "image", source: { type: "base64", media_type: file.type as "image/png" | "image/jpeg", data: file.data } } as const);
        let provider = "anthropic" as "anthropic" | "kie";
  const res = await withProvider(["format", "documents"], (client, p) => {
    provider = p;
    return client.beta.messages.parse({
          model: modelFor("read_rate_card"),
          max_tokens: 2000,
          system: "You read creators' media kits and rate cards. Copy each format and its price exactly as printed (ISO currency code). Never guess; skip anything without a price.",
          output_config: { effort: "low", format: betaZodOutputFormat(cardSchema) },
          messages: [{ role: "user", content: [doc, { type: "text", text: "List the formats and their prices." }] }],
        });
  });
        await countUsage(pricedModel(provider, provider === "kie" ? modelFor("read_rate_card") : res.model), res.usage, "read_rate_card");
        return res.parsed_output?.items ?? [];
      })();
  return items.filter((i) => i.amount > 0 && /^[A-Z]{3}$/i.test(i.currency) && i.format.trim()).map((i) => ({ format: i.format.trim().slice(0, 60), amount: i.amount, currency: i.currency.toUpperCase() })).slice(0, 12);
}
