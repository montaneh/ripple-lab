#!/usr/bin/env node
'use strict';
// Runs exactly once. No scheduler, network listener, repo writes or messaging.
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path');
for (const f of ['world', 'instrument', 'mind', 'codec']) require('./' + f + '.js');
if (fs.existsSync(path.join(__dirname, 'field.js'))) require('./field.js');
const store = path.resolve(
  process.env.RIPPLE_AGENT_HOME || path.join(os.homedir(), 'Ripple-Lab-Private', 'Tide'),
);
const stateFile = path.join(store, 'memory.json');
const output = (o) => console.log(JSON.stringify(o));
const today = () =>
  new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
function save(file, data) {
  const tmp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, data, { mode: 0o600 });
  fs.renameSync(tmp, file);
}
function read() {
  if (!fs.existsSync(stateFile)) return RippleMind.init();
  const s = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  if (
    s.v !== 1 ||
    !Array.isArray(s.history) ||
    !s.history.every(RippleCodec.check) ||
    !Array.isArray(s.archive) ||
    !Array.isArray(s.seen)
  )
    throw Error('无法读取原有记忆，已保留原文件。');
  return s;
}
function invitation(piece) {
  const words = RippleMind.description(piece),
    file = path.join(store, 'letters', piece.n + '-' + piece.p.seed + '.wav');
  if (!fs.existsSync(file)) {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    const signal = RippleInstrument.render(piece.p, RippleCodec.rate);
    if (!RippleMind.listen(signal, RippleCodec.rate)) throw Error('音质检查未通过。');
    save(file, Buffer.from(RippleCodec.wav(signal)));
  }
  return {
    ...words,
    round: piece.n,
    observation: piece.o.summary,
    measuredAt: piece.o.when,
    source: piece.o.link,
    choice: piece.choice,
    compared: RippleMind.count,
    alternate: piece.other.i,
    wav: file,
    play: RippleCodec.url(piece),
  };
}
async function main() {
  const cmd = process.argv[2] || '--explore';
  if (cmd === '--status' || cmd === '--latest') {
    const s = read();
    if (cmd === '--latest' && s.history.length)
      return output({ status: 'replay', ...invitation(s.history[0]) });
    return output({
      status: 'ready',
      rounds: s.round,
      experiments: s.round * RippleMind.count,
      archive: s.archive.length,
      stored: s.history.length,
      taste: s.taste,
      lastDaily: s.daily || null,
    });
  }
  if (!['--daily', '--explore'].includes(cmd))
    throw Error('Use --daily, --explore, --latest or --status.');
  fs.mkdirSync(store, { recursive: true, mode: 0o700 });
  const lock = path.join(store, '.lock');
  // Recover a stale lock from an interrupted render, without touching live jobs.
  if (fs.existsSync(lock) && Date.now() - fs.statSync(lock).mtimeMs > 300000) fs.unlinkSync(lock);
  try {
    fs.writeFileSync(lock, String(process.pid), { flag: 'wx', mode: 0o600 });
  } catch (e) {
    if (e.code === 'EEXIST') return output({ status: 'busy' });
    throw e;
  }
  try {
    const s = read(),
      day = today();
    if (cmd === '--daily' && s.daily === day) return output({ status: 'already_checked', day });
    const field = globalThis.RippleField;
    const sources = field ? [...RippleWorld.sources, field.source] : RippleWorld.sources;
    const observe = (id, seen) => (id === 'field' ? field.observe(seen) : RippleWorld.observe(id));
    const result = await RippleMind.explore(s, { sources, observe });
    if (result.reason === 'unavailable')
      return output({ status: 'unavailable', failed: result.failed });
    const record = result.piece
      ? { status: 'new', ...invitation(result.piece) }
      : { status: result.reason };
    const next = result.state;
    if (cmd === '--daily') next.daily = day;
    const event = {
      day,
      at: new Date().toISOString(),
      round: next.round,
      source: next.seen[0],
      failed: result.failed,
      status: record.status,
    };
    next.journal = [event, ...(s.journal || [])].slice(0, 120);
    save(stateFile, JSON.stringify(next));
    output({ ...record, failed: result.failed, checked: day });
  } finally {
    fs.unlinkSync(lock);
  }
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
