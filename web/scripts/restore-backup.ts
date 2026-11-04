// Restores a backup file into an EMPTY store (the database or .data folder the app is set up with).
// Needs the same NABLOKI_SECRET_KEY the backup was made with.
//
//   npx tsx scripts/restore-backup.ts nabloki-2026-11-04.nbk --confirm
import { readFileSync } from "node:fs";
import { unseal } from "../lib/backup";
import { kvSet } from "../lib/kv";
import { createRun, listAllRunIds } from "../lib/store";

async function main() {
  const [file] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  if (!file || !process.argv.includes("--confirm")) {
    console.error("Usage: npx tsx scripts/restore-backup.ts <file.nbk> --confirm");
    process.exit(1);
  }
  if ((await listAllRunIds()).length) {
    console.error("The store isn't empty: restore into a fresh database (or an empty NABLOKI_DATA_DIR).");
    process.exit(1);
  }
  const s = unseal(readFileSync(file));
  for (const row of s.kv) await kvSet(row.collection, row.id, row.data);
  for (const run of s.runs) await createRun(run);
  console.log(`Restored ${s.kv.length} records and ${s.runs.length} campaigns from ${s.at}.`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
