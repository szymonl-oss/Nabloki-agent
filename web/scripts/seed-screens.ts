// Fills a data folder with a lively demo agency (a campaign with conversations, decisions
// waiting, a client link), for the landing-page screenshots. Demo data only, no keys needed.
//   NABLOKI_DATA_DIR=/tmp/screens NABLOKI_DEMO=1 npx tsx scripts/seed-screens.ts pl
// Prints JSON: { runId, shareToken }.
import { createNewRun, fillGaps } from "../lib/agent/pipeline";
import { register } from "../lib/auth";
import { decisionsFor } from "../lib/decisions";
import { applyAction } from "../lib/outreach/actions";
import { defaultSettings } from "../lib/outreach/policy";
import { startOutreach, tick } from "../lib/outreach/runner";
import { createShare } from "../lib/share";
import { getRun } from "../lib/store";
import { createClient, updateWorkspace } from "../lib/workspace";

async function main() {
  const locale = (process.argv[2] === "en" ? "en" : "pl") as "pl" | "en";
  const pl = locale === "pl";
  const email = pl ? "ola@studiofala.pl" : "ola@studiofala.com";
  const user = await register({ email, password: "screens only 123456", name: "Ola", invite: null });
  const ws = user.workspaceId!;
  await updateWorkspace(ws, { name: "Studio Fala", onboardedAt: new Date().toISOString(), checklistHiddenAt: new Date().toISOString() });
  const client = await createClient({ workspaceId: ws, name: "Lumi Skin", url: "https://lumi.pl" });
  const brief = pl ? "Krem z filtrem SPF 50, Instagram i TikTok, mniejsi twórcy, budżet 5 tys. zł" : "SPF 50 sunscreen, Instagram and TikTok, smaller creators, budget €2,000";
  const created = await createNewRun({ url: "https://lumi.pl", brief, locale, workspaceId: ws, clientId: client.id, ownerId: user.id });
  await fillGaps(created.id);
  let run = (await getRun(created.id))!;

  // Six creators with a public email; the person approves each step.
  const ids = run.creators.filter((c) => c.name.length % 5 !== 0).slice(0, 6).map((c) => c.id);
  await startOutreach(run.id, ids, { ...defaultSettings({ brand: run.brand!, currency: pl ? "PLN" : "EUR", locale }), vetoHours: 0, autonomy: { first: "approve", followUp: "approve", reply: "approve" } });
  await tick(run.id);

  // A few rounds of the person approving, so there are replies and an agreement; the last
  // decisions stay waiting for the screenshots.
  const end = Date.now() + 25_000;
  let approved = 0;
  while (Date.now() < end) {
    await tick(run.id);
    run = (await getRun(run.id))!;
    const waiting = decisionsFor(run, { locale });
    if (approved >= 9 && waiting.length >= 2) break;
    const next = waiting.find((d) => d.options[0]?.actions.length);
    if (next && approved < 9) {
      for (const a of next.options[0].actions) await applyAction(run.id, a, email).catch(() => {});
      approved++;
    }
    await new Promise((r) => setTimeout(r, 150));
  }

  const { token } = await createShare({ runId: run.id, workspaceId: ws, createdBy: user.id, showPrices: false, showResults: true });
  console.log(JSON.stringify({ runId: run.id, shareToken: token, approved }));
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error(err);
    process.exit(1);
  },
);
