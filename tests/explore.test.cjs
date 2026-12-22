'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path'),
  { execFileSync } = require('node:child_process');
const script = path.resolve(__dirname, '../agent/explore.cjs');
function folder(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ripple-runner-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function run(dir, mode, offline = false) {
  const mock =
    'global.fetch=async url=>{if(' +
    offline +
    "||!String(url).includes('tidesandcurrents'))throw Error('offline');return Response.json({metadata:{id:'9414290'},data:Array.from({length:16},(_,i)=>({t:new Date(Date.now()-(15-i)*360000).toISOString(),v:String(1+i/30),q:'p',f:'0,0,0,0'}))})};";
  return JSON.parse(
    execFileSync(process.execPath, ['-e', mock + 'require(process.argv[1])', script, mode], {
      env: { ...process.env, RIPPLE_AGENT_HOME: dir },
      encoding: 'utf8',
    }),
  );
}
test('daily invitation is durable, playable, and generated at most once per Beijing calendar day', (t) => {
  const dir = folder(t);
  const letter = run(dir, '--daily');
  assert.equal(letter.status, 'new');
  const bytes = fs.readFileSync(letter.wav);
  assert.equal(bytes.toString('ascii', 0, 4), 'RIFF');
  assert.equal(bytes.length, 44 + 4 * 32000 * 19.2);
  const snapshot = fs.readFileSync(path.join(dir, 'memory.json'), 'utf8');
  assert.equal(run(dir, '--daily').status, 'already_checked');
  const after = run(dir, '--latest');
  assert.equal(after.status, 'replay');
  assert.equal(after.play, letter.play);
  assert.equal(fs.readFileSync(path.join(dir, 'memory.json'), 'utf8'), snapshot);
  assert.equal(run(dir, '--status').rounds, 1);
});
test('unavailable feeds produce no invitation, do not consume the day, and do not fabricate source data', (t) => {
  const dir = folder(t);
  assert.equal(run(dir, '--daily', true).status, 'unavailable');
  assert.equal(run(dir, '--status').rounds, 0);
  assert.equal(fs.existsSync(path.join(dir, 'letters')), false);
  assert.equal(run(dir, '--daily').status, 'new');
});
