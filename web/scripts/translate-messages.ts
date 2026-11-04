// Translates the interface into every language from English: what's missing, and what changed
// in English since the last run. Placeholders, braces and plural forms are checked in code;
// anything that fails the check stays in English (the app falls back to it) and is listed.
//
//   ANTHROPIC_API_KEY=… npm run translate            all languages
//   npm run translate -- --locales de,fr --dry        only count what's to do
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { runParseStep } from "../lib/agent/llm";
import { fingerprint, flatten, setPath, todo, validTranslation, type State } from "../lib/i18n/catalog";

const DIR = path.join(__dirname, "..", "messages");
const STATE = path.join(DIR, ".translation-state.json");
const LANGS: Record<string, { name: string; register: string }> = {
  de: { name: "German", register: "informal du, as friendly software does" },
  es: { name: "Spanish (neutral, for Spain and Latin America)", register: "informal tú" },
  fr: { name: "French", register: "formal vous" },
  it: { name: "Italian", register: "informal tu" },
  pt: { name: "European Portuguese", register: "neutral, avoid tu/você where possible" },
  nl: { name: "Dutch", register: "informal je" },
};
const BATCH = 80;

const args = process.argv.slice(2);
const only = args.find((a) => a.startsWith("--locales"))?.split("=")[1] ?? (args.includes("--locales") ? args[args.indexOf("--locales") + 1] : null);
const dry = args.includes("--dry");
const locales = only ? only.split(",").filter((l) => LANGS[l]) : Object.keys(LANGS);

const read = (f: string) => JSON.parse(readFileSync(f, "utf8"));
const en = read(path.join(DIR, "en.json"));
const pl = flatten(read(path.join(DIR, "pl.json")));
const plOf = new Map(pl);
let state: State = {};
try {
  state = read(STATE);
} catch {}

const schema = z.object({ items: z.array(z.object({ key: z.string(), text: z.string() })) });

async function translate(lang: string, entries: [string, string][]) {
  const { name, register } = LANGS[lang];
  const out = await runParseStep({
    task: "translate",
    effort: "low",
    schema,
    system: `You translate the interface of Nabloki, an AI influencer-marketing tool for brands and agencies, into ${name} (${register}).
Keep it short, plain and natural: no jargon, the way a good local app says it. Keep "Nabloki" and product names as they are.
Keep every {placeholder} exactly, and ICU messages intact: translate only the words inside plural/select branches, keep the keywords (plural, select, one, few, many, other, =0…) and add the plural categories ${name} needs.
Keep emoji, «quotes» style of the target language, line breaks and punctuation like … and →.
Return every key you were given, with its translation.`,
    prompt: `Translate these interface texts. The Polish original is given where it helps with meaning.\n\n${JSON.stringify(
      entries.map(([key, text]) => ({ key, english: text, ...(plOf.get(key) ? { polish: plOf.get(key) } : {}) })),
    )}`,
  });
  return new Map(out.items.map((i) => [i.key, i.text]));
}

async function main() {
  if (!dry && !process.env.ANTHROPIC_API_KEY) {
    console.error("Brak klucza AI (ANTHROPIC_API_KEY). Ustaw go w ustawieniach środowiska i uruchom ponownie. / No AI key (ANTHROPIC_API_KEY) set.");
    process.exit(1);
  }
  let failed = 0;
  for (const lang of locales) {
    const file = path.join(DIR, `${lang}.json`);
    const target = read(file);
    const work = todo(en, target, state[lang]);
    console.log(`${lang}: ${work.length} to translate`);
    if (dry || !work.length) continue;
    state[lang] ??= {};
    for (let i = 0; i < work.length; i += BATCH) {
      const batch = work.slice(i, i + BATCH);
      let got = await translate(lang, batch).catch((e) => (console.error(`  batch ${i / BATCH + 1} failed:`, e instanceof Error ? e.message : e), new Map<string, string>()));
      // One more try for the ones that came back broken or missing.
      const retry = batch.filter(([k, v]) => !validTranslation(v, got.get(k) ?? ""));
      if (retry.length) {
        const again = await translate(lang, retry).catch(() => new Map<string, string>());
        got = new Map([...got, ...again]);
      }
      for (const [k, v] of batch) {
        const t = got.get(k);
        if (t && validTranslation(v, t)) {
          setPath(target, en, k, t);
          state[lang][k] = fingerprint(v);
        } else {
          failed++;
          console.warn(`  kept in English: ${lang} ${k}`);
        }
      }
      writeFileSync(file, `${JSON.stringify(target, null, 2)}\n`);
      writeFileSync(STATE, `${JSON.stringify(state, null, 2)}\n`);
      console.log(`  ${Math.min(i + BATCH, work.length)}/${work.length}`);
    }
  }
  console.log(failed ? `Done. ${failed} texts stayed in English (see above).` : "Done.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
