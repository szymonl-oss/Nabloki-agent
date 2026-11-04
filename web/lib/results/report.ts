import { z } from "zod";
import { runParseStep } from "../agent/llm";
import type { Run } from "../agent/schemas";
import { buildReport } from "./policy";
import type { RunReport } from "./schemas";

const narrativeSchema = z.object({ text: z.string().describe("5-7 short sentences, plain text") });

const money = (n: number, currency: string, locale: string) => {
  try {
    return new Intl.NumberFormat(locale, { style: "currency", currency, maximumFractionDigits: 0 }).format(n);
  } catch {
    return `${Math.round(n)} ${currency}`;
  }
};

const plPlural = (n: number, one: string, few: string, many: string) => {
  if (n === 1) return one;
  const d = n % 10;
  const t = n % 100;
  return d >= 2 && d <= 4 && (t < 12 || t > 14) ? few : many;
};

function demoNarrative(report: RunReport, locale: "pl" | "en", creatorReported: boolean) {
  const { totals: tt, currency } = report;
  const best = report.creators[0];
  const loc = locale === "pl" ? "pl-PL" : "en-GB";
  const x = (n: number) => `${n.toLocaleString(loc, { maximumFractionDigits: 1 })}×`;
  if (locale === "pl") {
    return [
      `Opublikowano ${tt.published} ${plPlural(tt.published, "materiał", "materiały", "materiałów")} za łącznie ${money(tt.cost, currency, loc)}.`,
      `Kody rabatowe dały ${tt.orders} ${plPlural(tt.orders, "zamówienie", "zamówienia", "zamówień")} i ${money(tt.revenue, currency, loc)} przychodu${tt.roas !== null ? `, czyli zwrot ${x(tt.roas)} kosztów` : ""}.`,
      best ? `Najlepszy wynik: ${best.creatorName}${best.roas !== null ? ` (zwrot ${x(best.roas)})` : ""}.` : "",
      `Proponuję przesunąć budżet w stronę twórców z najwyższym zwrotem i zaproponować im stałą współpracę.`,
      creatorReported ? `Część liczb podali sami twórcy, więc traktuj je jako szacunek.` : "",
    ].filter(Boolean).join(" ");
  }
  return [
    `${tt.published} posts went live for a total of ${money(tt.cost, currency, loc)}.`,
    `Discount codes drove ${tt.orders} orders and ${money(tt.revenue, currency, loc)} in revenue${tt.roas !== null ? `, a ${x(tt.roas)} return on cost` : ""}.`,
    best ? `${best.creatorName} performed best${best.roas !== null ? ` (${x(best.roas)} return)` : ""}.` : "",
    `I suggest shifting budget towards the highest-return creators and offering them a long-term partnership.`,
    creatorReported ? `Some numbers were reported by the creators themselves, so treat them as estimates.` : "",
  ].filter(Boolean).join(" ");
}

/** Numbers come from `buildReport`; the model only turns them into a short summary. */
export async function writeReport(run: Run): Promise<{ text: string; at: string; report: RunReport }> {
  const report = buildReport(run);
  // Say "estimates" only when creator-reported numbers were actually used.
  const creatorReported = (run.outreach?.deals ?? []).some((d) => d.production?.results?.snapshots.some((x) => x.source === "creator"));
  let text: string;
  if (run.demo) {
    text = demoNarrative(report, run.locale, creatorReported);
  } else {
    const res = await runParseStep({
      task: "report",
      system: `You write short campaign result summaries for a brand. Use only the numbers given; never invent or recompute figures. Write in ${run.locale === "pl" ? "Polish" : "English"}. Plain text.`,
      effort: "low",
      schema: narrativeSchema,
      prompt: `Results (currency ${report.currency}; cpm = cost per 1000 views, cpa = cost per order, roas = revenue / cost; null = no data):
${JSON.stringify(report, null, 2)}

Write 5-7 sentences: what was spent and earned, who performed best and worst, one or two concrete recommendations for the next campaign${creatorReported ? ", and a note that creator-reported numbers are estimates" : ""}.`,
    });
    text = res.text;
  }
  return { text, at: new Date().toISOString(), report };
}
