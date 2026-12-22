'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const instrument = require('../agent/instrument.js');
require('../agent/world.js');
require('../agent/mind.js');
require('../agent/codec.js');
const { RippleMind: mind, RippleWorld: world, RippleCodec: codec } = globalThis;

const time = Date.UTC(2026, 2, 10, 18);
const series = (fn) => Array.from({ length: 16 }, (_, i) => fn(i));
const observation = (id = 'quake', key = id + '-0') => ({
  ...world.sources.find((s) => s.id === id),
  id,
  key,
  when: new Date(time).toISOString(),
  summary: '试测 · 变化 🌊',
  mapping: '测试用等距序列',
  flux: series((i) => i / 15),
});
const distance = (a, b) => Math.sqrt(a.reduce((s, x, i) => s + (x - b[i]) ** 2, 0) / a.length);
const round4 = (x) => Math.round(x * 10000) / 10000;
const tone = (hz) =>
  Float32Array.from({ length: 8000 }, (_, i) => 0.3 * Math.sin((2 * Math.PI * hz * i) / 8000));

test('audio analysis distinguishes brightness, pauses, dynamics and stereo width', () => {
  const low = tone(200),
    high = tone(1200),
    silence = new Float32Array(8000);
  const pulse = low.map((x, i) => (i % 800 < 400 ? x : 0));
  const flat = mind.listen([low, low]),
    gated = mind.listen([pulse, pulse]);
  assert.ok(mind.listen([high, high]).v[0] > flat.v[0]);
  assert.ok(gated.v[1] > flat.v[1] && gated.v[2] > flat.v[2]);
  assert.equal(flat.v[3], 0);
  assert.ok(mind.listen([low, high]).v[3] > 0);
  assert.equal(flat.peak, 0.3);
  assert.equal(mind.listen([silence, silence]), null);
  for (const bad of [Infinity, NaN, 1.2]) {
    const broken = low.slice();
    broken[19] = bad;
    assert.equal(mind.listen([broken, high]), null);
  }
  assert.throws(() => mind.listen([low, low.slice(1)]));
  assert.throws(() => mind.listen([low.slice(0, 3999), high.slice(0, 3999)]));
});

test('16 real stereo auditions are measured, ranked and compared to the most distinct alternative', async (t) => {
  // Spy on the renderer without replacing its output. Independently score the
  // first round where all candidates have equal novelty and no prior history.
  const render = t.mock.method(instrument, 'render');
  const input = mind.init(),
    obs = observation(),
    progress = [];
  const { state, piece, tried } = await mind.study(input, obs, {
    time,
    yieldUI: true,
    progress: (i, total) => progress.push([i, total]),
  });
  assert.equal(tried, 16);
  assert.equal(render.mock.callCount(), 16);
  assert.deepEqual(
    progress,
    series((i) => [i + 1, 16]),
  );
  const target = [0.25 + 0.56 * 0.5, 0.22 + (1 - 2.5 / 15) * 0.5, 0.18 + (0.69 * 2.5) / 15, 0.75];
  const scores = render.mock.calls.map(({ arguments: [p, rate, quick], result }, i) => {
    assert.equal(rate, 8000);
    assert.equal(quick, true);
    assert.deepEqual(
      result.map((c) => c.length),
      [38400, 38400],
    );
    assert.deepEqual(p.flux, obs.flux);
    const { v } = mind.listen(result, rate);
    assert.ok(v.every((x) => x >= 0 && x <= 1));
    const balance = 1 - 0.43 * Math.abs(v[1] - 0.44) - 0.3 * Math.abs(v[2] - 0.53);
    const quality =
      0.43 * (1 - distance(input.taste, v)) + 0.29 * (1 - distance(v, target)) + 0.28 * balance;
    return { i: i + 1, p, v, quality };
  });
  assert.equal(new Set(scores.map((c) => c.p.seed)).size, 16);
  const [best, ...others] = scores.sort((a, b) => b.quality - a.quality);
  const far = others.sort((a, b) => distance(b.v, best.v) - distance(a.v, best.v))[0];
  assert.deepEqual([piece.choice, piece.p, piece.ear], [best.i, best.p, best.v]);
  assert.deepEqual(piece.other, { p: far.p, v: far.v, i: far.i });
  assert.equal(piece.created, time);
  assert.deepEqual(piece.before, input.taste);
  assert.deepEqual(
    state.taste,
    input.taste.map((x, i) => round4(0.84 * x + 0.16 * best.v[i])),
  );
  assert.deepEqual(state.history, [piece]);
  assert.equal(state.sources.quake.error, round4(distance(best.v, target)));
  assert.deepEqual(input, mind.init());
  assert.ok(state.archive.length && state.archive.length <= 16);
  assert.equal(new Set(state.archive.map((a) => a.cell)).size, state.archive.length);
});

test('learning resumes from JSON, does not mutate earlier rounds or depend on personal ratings', async () => {
  const first = await mind.study(mind.init(), observation(), { time });
  const previous = first.state,
    saved = structuredClone(previous);
  const next = observation('tide', 'tide-1');
  const { state, piece } = await mind.study(previous, next, { time: time + 1 });
  assert.deepEqual(previous, saved);
  assert.notEqual(state.history[1], previous.history[0]);
  assert.notEqual(state.archive, previous.archive);
  assert.deepEqual(piece.prev, first.piece.ear);
  assert.deepEqual(piece.before, first.piece.after);
  assert.deepEqual(state.history, [piece, first.piece]);
  assert.deepEqual(state.seen, [next.key, first.piece.o.key]);
  assert.equal(state.round, 2);
  assert.equal(state.sources.quake.visits, 1);
  assert.equal(state.sources.tide.last, 2);
  const restored = JSON.parse(JSON.stringify(previous));
  restored.ratings = [1, 0, 1];
  restored.strikes = [{ x: 0.1, y: 0.3, t: 1 }];
  const replay = await mind.study(restored, next, { time: time + 1 });
  assert.deepEqual(replay.piece, piece);
  assert.deepEqual(replay.state.archive, state.archive);
  assert.deepEqual(codec.unpack(codec.pack(piece)).prev, first.piece.ear);
});

test('quiet rounds retain the previous work and taste, duplicates do not render and silence cannot replace it', async (t) => {
  const { state, piece } = await mind.study(mind.init(), observation(), { time });
  const snapshot = structuredClone(state);
  // Force every new audition to sound exactly like the last accepted work.
  const sameSound = instrument.render(piece.p, 8000, true);
  const render = t.mock.method(instrument, 'render', () => sameSound);
  const obs = observation('quake', 'quake-revision');
  const quiet = await mind.study(state, obs, { time: time + 1 });
  assert.equal(quiet.reason, 'quiet');
  assert.equal(quiet.piece, undefined);
  assert.equal(quiet.state.round, 2);
  assert.equal(quiet.state.sources.quake.visits, 2);
  assert.equal(quiet.state.lastCheck, time + 1);
  assert.deepEqual(quiet.state.history, state.history);
  assert.deepEqual(quiet.state.taste, state.taste);
  assert.deepEqual(state, snapshot);
  const same = await mind.study(quiet.state, obs);
  assert.equal(same.reason, 'same');
  assert.equal(same.state, quiet.state);
  assert.equal(render.mock.callCount(), 16);
  const silence = new Float32Array(8000);
  render.mock.mockImplementation(() => [silence, silence]);
  await assert.rejects(mind.study(state, obs), /不足/);
  assert.deepEqual(state, snapshot);
});

test('exploration skips unavailable, mismatched and repeated observations in priority order', async () => {
  const state = mind.init(),
    sources = world.sources.slice(0, 4);
  const ordered = mind.priorities(state, sources),
    calls = [],
    signals = [];
  state.seen.push('known');
  const result = await mind.explore(state, {
    sources,
    signal: (...args) => signals.push(args),
    observe: async (id, seen) => {
      calls.push(id);
      assert.deepEqual(seen, ['known']);
      if (calls.length === 1) throw Error('offline fixture');
      if (calls.length === 2) return observation(ordered[0].id);
      return observation(id, calls.length === 3 ? 'known' : 'fresh');
    },
  });
  assert.deepEqual(
    calls,
    ordered.map((s) => s.id),
  );
  assert.deepEqual(
    result.failed,
    ordered.slice(0, 2).map((s) => s.label),
  );
  assert.deepEqual(
    signals.filter(([type]) => type === 'experiment'),
    series((i) => ['experiment', i + 1, 16]),
  );
  assert.equal(result.piece.o.id, ordered[3].id);
  assert.deepEqual(result.state.seen, ['fresh', 'known']);
  assert.deepEqual(Object.keys(result.state.sources), [ordered[3].id]);
  assert.equal(mind.priorities(result.state, sources).at(-1).id, ordered[3].id);
  const unavailable = await mind.explore(state, { sources, observe: async () => null });
  assert.equal(unavailable.reason, 'unavailable');
  assert.equal(unavailable.failed.length, sources.length);
  assert.equal(unavailable.state, state);
});

test('public tide adapter feeds the model, ignores repeats and studies a revised measurement', async (t) => {
  t.mock.method(Date, 'now', () => time);
  const data = series((i) => ({
    t: new Date(time - (15 - i) * 360000).toISOString(),
    v: String(i / 10),
    q: 'p',
    f: '0,0,0,0',
  }));
  void globalThis.fetch; // Node 20 installs fetch lazily through an accessor.
  const fetch = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ metadata: { id: '9414290' }, data }),
  );
  const sources = world.sources.filter((s) => s.id === 'tide');
  const first = await mind.explore(mind.init(), { sources });
  assert.deepEqual(
    first.piece.p.flux,
    series((i) => i / 10 / 1.5),
  );
  assert.equal(first.piece.o.link, sources[0].link);
  const same = await mind.explore(first.state, { sources });
  assert.equal(same.reason, 'same');
  assert.equal(same.state, first.state);
  data[5].v = '1.27';
  const revised = await mind.explore(first.state, { sources });
  assert.equal(revised.state.round, 2);
  assert.equal(revised.state.sources.tide.visits, 2);
  assert.notEqual(revised.state.seen[0], first.state.seen[0]);
  assert.equal(fetch.mock.callCount(), 3);
});

test('the invitation replays both versions and the observation, excluding any private extras', async () => {
  const { state, piece } = await mind.study(mind.init(), observation(), { time });
  const { link, ...shared } = piece.o;
  const enriched = {
    ...piece,
    o: { ...piece.o, link: 'https://private.invalid/', raw: 'private recording' },
    journal: state.seen,
    archive: state.archive,
    strikes: [{ x: 1 }],
    name: 'private name',
  };
  const url = new URL(codec.url(enriched));
  assert.equal(url.origin + url.pathname, 'https://montaneh.github.io/ripple-lab/agent/');
  assert.equal(url.search, '');
  assert.match(url.hash, /^#s=[A-Za-z0-9_-]{1,6000}$/);
  const token = url.hash.slice(3);
  assert.equal(token, codec.pack(piece));
  const restored = codec.unpack(token);
  assert.deepEqual(restored, { ...piece, o: shared });
  assert.equal(world.sources.find((s) => s.id === restored.o.id).link, link);
  assert.deepEqual(mind.description(restored), mind.description(piece));
  assert.equal(codec.pack(restored), token);
  for (const { p, v } of [{ p: restored.p, v: restored.ear }, restored.other]) {
    assert.deepEqual(mind.listen(instrument.render(p, 8000, true)).v, v);
  }
});

test('invalid observations, inconsistent recipes and malformed invitations are rejected', async (t) => {
  const { piece } = await mind.study(mind.init(), observation(), { time });
  const render = t.mock.method(instrument, 'render');
  const badObs = [
    { id: 'wrong id' },
    { when: 'invalid' },
    { key: '' },
    { mapping: 'x'.repeat(501) },
    { flux: [] },
    { flux: series(() => NaN) },
    { flux: series(() => 1.01) },
  ];
  for (const change of badObs) {
    const o = { ...piece.o, ...change };
    assert.ok(!mind.validObs(o));
    await assert.rejects(mind.study(mind.init(), o));
  }
  for (const change of [
    { v: 99 },
    { n: 0 },
    { other: null },
    { prev: 0 },
    { before: undefined },
    { after: [1] },
    { ear: [0, 0, 0, NaN] },
    { created: -1 },
    { choice: 17 },
    { choice: piece.other.i },
    { p: { ...piece.p, seed: 0 } },
    { p: { ...piece.p, flux: series(() => 0) } },
    { p: { ...piece.p, light: Infinity } },
    { p: { ...piece.p, density: -1 } },
  ]) {
    const invalid = { ...piece, ...change };
    assert.equal(codec.check(invalid), false);
    assert.throws(() => codec.pack(invalid));
  }
  assert.equal(codec.check(null), false);
  const encoded = (data) => Buffer.from(JSON.stringify(data)).toString('base64url');
  const decoded = JSON.parse(Buffer.from(codec.pack(piece), 'base64url'));
  decoded[3][0] = -1;
  for (const token of [
    '',
    '!invalid',
    'a'.repeat(6001),
    encoded([]),
    encoded({}),
    encoded(decoded),
  ]) {
    assert.throws(() => codec.unpack(token));
  }
  assert.equal(render.mock.callCount(), 0);
});

test('local listening keeps a bounded 16-value contour, no audio samples, filename or hidden tail', async () => {
  const rate = 8000,
    sound = new Float32Array(rate * 25);
  sound.set(tone(300));
  assert.throws(() => codec.hearLocal(sound.slice(0, 3999), rate));
  assert.throws(() => codec.hearLocal(new Float32Array(8000), rate));
  const obs = codec.hearLocal(sound, rate);
  assert.equal(obs.id, 'local');
  assert.equal(obs.flux.length, 16);
  assert.equal(obs.flux[0], 1);
  assert.ok(obs.flux.slice(1).every((n) => n === 0));
  sound.fill(1, 24 * rate);
  assert.equal(codec.hearLocal(sound, rate).key, obs.key);
  const { piece } = await mind.study(mind.init(), obs, { time });
  const restored = codec.unpack(
    codec.pack({ ...piece, o: { ...obs, filename: 'private', audio: sound } }),
  );
  assert.deepEqual(restored.o, obs);
});

test('co-creation mixes human and reply notes at the right sample, preserving the source', async () => {
  const {
    piece: { p },
  } = await mind.study(mind.init(), observation(), { time });
  assert.equal(codec.rate, 32000);
  assert.equal(codec.duration, 19.2);
  const song = instrument.render(p, codec.rate);
  const source = song.map((ch) => ch.slice());
  const event = { x: 0.65, y: 0.12, t: 0.25, power: 0.92 };
  const voice = instrument.strike(p, event.x, event.y, event.power, codec.rate);
  const first = Math.round(event.t * codec.rate);
  const at = voice[0].findIndex((x) => Math.abs(x) > 0.05);
  assert.ok(at > 0);
  for (const reply of [true, false]) {
    const mix = codec.mix(
      song,
      [
        { ...event, reply },
        { ...event, t: codec.duration - 0.1 },
      ],
      p,
      0.5,
    );
    for (let c = 0; c < 2; c++) {
      assert.equal(mix[c].length, codec.rate * codec.duration);
      assert.equal(mix[c][first - 1], song[c][first - 1] * 0.5);
      const expected = song[c][first + at] * 0.5 + voice[c][at] * (reply ? 0.53 : 0.89);
      assert.equal(mix[c][first + at], Math.fround(expected));
      assert.ok(mix[c].every(Number.isFinite));
    }
  }
  assert.deepEqual(song, source);
});

test('WAV is stereo little-endian PCM16 with correct sizes, linked normalization and tail fade', () => {
  const frames = 2000,
    left = new Float32Array(frames).fill(2),
    right = new Float32Array(frames).fill(-1);
  const bytes = Buffer.from(codec.wav([left, right]));
  assert.equal(bytes.length, 44 + frames * 4);
  assert.equal(bytes.toString('ascii', 0, 4), 'RIFF');
  assert.equal(bytes.readUInt32LE(4), bytes.length - 8);
  assert.equal(bytes.toString('ascii', 8, 16), 'WAVEfmt ');
  assert.equal(bytes.readUInt32LE(16), 16);
  assert.equal(bytes.readUInt16LE(20), 1);
  assert.equal(bytes.readUInt16LE(22), 2);
  assert.equal(bytes.readUInt32LE(24), codec.rate);
  assert.equal(bytes.readUInt32LE(28), codec.rate * 4);
  assert.equal(bytes.readUInt16LE(32), 4);
  assert.equal(bytes.readUInt16LE(34), 16);
  assert.equal(bytes.toString('ascii', 36, 40), 'data');
  assert.equal(bytes.readUInt32LE(40), frames * 4);
  assert.equal(bytes.readInt16LE(44), Math.round(0.92 * 32767));
  assert.equal(bytes.readInt16LE(46), Math.round(-0.46 * 32767));
  assert.ok(Math.abs(bytes.readInt16LE(bytes.length - 4)) < 25);
  assert.ok(Math.abs(bytes.readInt16LE(bytes.length - 2)) < 13);
});

test('same source contour with a new timestamp cannot trigger another letter', async () => {
  const o = observation();
  const one = await mind.study(mind.init(), o, { time });
  assert.ok(one.piece);
  const later = { ...o, key: o.key + '-later', when: new Date(time + 60000).toISOString() };
  const two = await mind.study(one.state, later, { time: time + 60000 });
  assert.equal(two.reason, 'quiet');
  assert.equal(two.state.history.length, 1);
  assert.deepEqual(two.state.taste, one.state.taste);
});
