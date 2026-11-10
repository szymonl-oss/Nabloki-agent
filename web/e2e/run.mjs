#!/usr/bin/env node
// Runs the browser suites against a production build of the app, each on a fresh database.
//   node e2e/run.mjs                 all three suites
//   node e2e/run.mjs public agency   only these
// Needs: `npm run build` done, a Postgres server (E2E_PG_ADMIN_URL), Playwright with Chromium.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import postgres from "postgres";

const here = path.dirname(fileURLToPath(import.meta.url));
const web = path.resolve(here, "..");
const out = path.join(here, ".out");
const port = Number(process.env.E2E_PORT || 3400);
const base = `http://127.0.0.1:${port}`;
const mailPort = Number(process.env.E2E_MAIL_PORT || 2525);
// A connection that may create databases; the suites use the database `nabloki_e2e` next to it.
const adminUrl = process.env.E2E_PG_ADMIN_URL || "postgres://postgres@127.0.0.1:5433/postgres";
const dbName = "nabloki_e2e";
const dbUrl = (() => {
  const u = new URL(adminUrl);
  u.pathname = `/${dbName}`;
  return u.toString();
})();

/** `open`: anyone can sign up and the app can send email (caught by smtp-sink.cjs). */
const SUITES = { public: { open: false }, agency: { open: false }, accounts: { open: true } };

const wanted = process.argv.slice(2);
const unknown = wanted.filter((s) => !(s in SUITES));
if (unknown.length) {
  console.error(`Unknown suite: ${unknown.join(", ")}. Choose from: ${Object.keys(SUITES).join(", ")}.`);
  process.exit(2);
}
if (!existsSync(path.join(web, ".next", "BUILD_ID"))) {
  console.error("No production build found. Run `npm run build` first.");
  process.exit(2);
}

async function freshDatabase() {
  const sql = postgres(adminUrl, { max: 1, onnotice: () => {} });
  try {
    await sql.unsafe(`drop database if exists ${dbName} with (force)`);
    await sql.unsafe(`create database ${dbName}`);
  } finally {
    await sql.end();
  }
}

function start(cmd, args, env) {
  // Its own process group, so stopping it also stops whatever it started.
  const child = spawn(cmd, args, { cwd: web, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"], detached: true });
  let log = "";
  child.stdout.on("data", (d) => (log += d));
  child.stderr.on("data", (d) => (log += d));
  return { child, log: () => log };
}

function stop(proc) {
  if (!proc || proc.child.exitCode !== null) return;
  try {
    process.kill(-proc.child.pid, "SIGTERM");
  } catch {}
}

async function waitForApp(app) {
  for (let i = 0; i < 90; i++) {
    if (app.child.exitCode !== null) break;
    const res = await fetch(`${base}/api/health`).catch(() => null);
    if (res?.ok) return;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`The app did not start on ${base}.\n${app.log().slice(-2000)}`);
}

async function runSuite(name) {
  const dir = path.join(out, name);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(path.join(dir, "mail"), { recursive: true });
  await freshDatabase();

  const { open } = SUITES[name];
  const sink = open ? start(process.execPath, [path.join(here, "smtp-sink.cjs"), path.join(dir, "mail"), String(mailPort)], {}) : null;
  const app = start(process.execPath, [path.join(web, "node_modules", "next", "dist", "bin", "next"), "start", "-p", String(port)], {
    DATABASE_URL: dbUrl,
    NABLOKI_DATA_DIR: path.join(dir, "files"),
    // The first account with this address becomes the platform admin (sign-up is invitation-only).
    ADMIN_EMAIL: "szef@agencja-test.pl",
    NABLOKI_SECRET_KEY: "e2e-secret-key-0123456789abcdef",
    CRON_SECRET: "e2e-cron",
    // Like Vercel: no background loop, the agent moves on the cron address and while a page is open.
    NABLOKI_BACKGROUND: "0",
    NABLOKI_TICK_MS: "3000",
    // Demo creators answer at once and a "day" takes under half a second.
    NABLOKI_DEMO_DELAY_MS: "0",
    NABLOKI_DEMO_DAY_MS: "400",
    NABLOKI_DEMO_HOUR_MS: "20",
    ...(open
      ? { NABLOKI_OPEN_SIGNUP: "1", SMTP_HOST: "127.0.0.1", SMTP_PORT: String(mailPort), SMTP_USER: "system@nabloki.test", SMTP_PASS: "x", NABLOKI_ALLOW_PRIVATE_HOSTS: "1" }
      : {}),
  });

  try {
    await waitForApp(app);
    const code = await new Promise((resolve) => {
      const suite = spawn(process.execPath, [path.join(here, `${name}.cjs`)], {
        cwd: web,
        stdio: "inherit",
        env: { ...process.env, E2E_BASE_URL: base, E2E_OUT: path.join(dir, "shots"), E2E_MAIL: path.join(dir, "mail"), E2E_CRON_SECRET: "e2e-cron" },
      });
      suite.on("exit", (c) => resolve(c ?? 1));
    });
    if (code !== 0) console.log(`\nServer log (end):\n${app.log().slice(-1500)}`);
    return code === 0;
  } finally {
    stop(app);
    stop(sink);
    // The port must be free before the next suite starts its own server.
    await new Promise((r) => setTimeout(r, 1500));
  }
}

const results = [];
for (const name of wanted.length ? wanted : Object.keys(SUITES)) {
  console.log(`\n######## ${name} ########`);
  const started = Date.now();
  let passed = false;
  try {
    passed = await runSuite(name);
  } catch (err) {
    console.error(err instanceof Error ? err.message : err);
  }
  results.push({ name, passed, seconds: Math.round((Date.now() - started) / 1000) });
}

console.log("\n######## result ########");
for (const r of results) console.log(`${r.passed ? "PASS" : "FAIL"}  ${r.name}  (${r.seconds}s)`);
process.exit(results.every((r) => r.passed) ? 0 : 1);
