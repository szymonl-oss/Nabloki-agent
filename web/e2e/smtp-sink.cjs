// Catches every email the app sends, one file per message, for the tests to read.
// Usage: node smtp-sink.cjs <folder> [port]
const { SMTPServer } = require('smtp-server');
const fs = require('fs');
const dir = process.argv[2];
fs.mkdirSync(dir, { recursive: true });
let n = 0;
new SMTPServer({
  secure: false, disabledCommands: ['STARTTLS'], allowInsecureAuth: true, authOptional: true,
  onAuth: (a, s, cb) => cb(null, { user: a.username }),
  onData(stream, session, cb) { let raw = ''; stream.on('data', (c) => (raw += c)); stream.on('end', () => { fs.writeFileSync(`${dir}/${Date.now()}-${n++}.eml`, raw); cb(); }); },
}).listen(Number(process.argv[3] || 2525), '127.0.0.1');
