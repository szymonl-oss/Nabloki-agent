// Shared by the browser suites: where the app runs, where output goes, and the tally of checks.
const fs = require('fs');
const path = require('path');

/** The app under test (run.mjs starts it and sets this). */
const B = (process.env.E2E_BASE_URL || 'http://127.0.0.1:3400').replace(/\/$/, '');
/** Screenshots of failures and anything worth a look afterwards. */
const OUT = process.env.E2E_OUT || path.join(__dirname, '.out', 'shots');
/** Where smtp-sink.cjs drops the emails the app sends. */
const MAIL = process.env.E2E_MAIL || path.join(__dirname, '.out', 'mail');
fs.mkdirSync(OUT, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** One tally per suite: every check prints as it happens, finish() sums up and sets the exit code. */
function tally(name) {
  const lines = [];
  const say = (kind, m) => { lines.push(`${kind} ${m}`); console.log(`${kind} ${m}`); };
  return {
    ok: (cond, m) => say(cond ? 'OK  ' : 'FAIL', m),
    note: (m) => say('NOTE', m),
    /** `errors`: page crashes and server errors seen along the way; any of them fails the suite too. */
    finish(errors = []) {
      const failed = lines.filter((l) => l.startsWith('FAIL'));
      const seen = [...new Set(errors)];
      console.log(`\n==== ${name} ====`);
      console.log(lines.filter((l) => !l.startsWith('OK')).join('\n') || 'all passed');
      if (seen.length) console.log(`errors seen:\n${seen.slice(0, 40).join('\n')}`);
      console.log(`${lines.filter((l) => l.startsWith('OK')).length} OK, ${failed.length} FAIL, ${seen.length} errors`);
      process.exitCode = failed.length || seen.length ? 1 : 0;
    },
  };
}

module.exports = { B, OUT, MAIL, sleep, tally };
