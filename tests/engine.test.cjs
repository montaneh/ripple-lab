'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Lab = require('../src/engine.js');

function near(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-9, `expected ${expected}, got ${actual}`);
}

// Points use milliseconds and thousandths of the surface width and height.
function duet() {
  return {
    ratio: 1,
    ms: 400,
    points: [
      [0, 0, 200, 500, 0],
      [200, 1, 680, 500, 0],
      [250, 0, 200, 500, 2],
      [300, 1, 680, 500, 2],
    ],
  };
}

test('the first ripple travels farther before a delayed second touch meets it', () => {
  const settings = Lab.defaults('ripple');
  const notes = [];
  const live = Lab.engine(settings, 1, (note) => notes.push(note));
  for (const point of duet().points) live.point(point);
  live.advance(0.599);
  assert.deepEqual(
    notes.map((n) => n.kind),
    ['touch', 'touch'],
  );
  live.advance(0.601);
  live.advance(2);
  assert.equal(notes.length, 3);
  const bell = notes[2];
  assert.equal(bell.kind, 'bell');
  near(bell.t, 0.6);
  near(bell.x, 0.488);
  near(bell.y, 0.5);
  near(bell.hz, 2 * notes[0].hz);
  // The bell rings after the clip ends, even though both fingers lifted.
  assert.deepEqual(Lab.score(duet(), settings), notes);
});

test('wave speed and recorded aspect ratio change the meeting time', () => {
  const settings = Lab.defaults('ripple');
  near(Lab.speed(settings), 0.48);
  const faster = { ...settings, motion: 150 };
  near(Lab.speed(faster), 0.72);
  near(Lab.score(duet(), faster)[2].t, 0.1 + 1 / 3);
  const wide = { ...duet(), ratio: 4 };
  near(Lab.score(wide, settings)[2].t, 1.1);
  const a = { x: 0.5, y: 0.2, hz: 220, t: 0 };
  const b = { ...a, y: 0.68 };
  near(Lab.meet(a, b, 0.48, 4).t, 0.25);
  assert.equal(Lab.meet(a, a, 0.48, 1), null);
  assert.equal(Lab.meet(a, { ...b, t: 1.1 }, 0.48, 1), null);
  assert.equal(Lab.meet(a, b, 0.1, 1), null);
});

test('ripple drags need distance and time and cannot harmonize with themselves', () => {
  const settings = Lab.defaults('ripple');
  const clip = {
    ratio: 1,
    ms: 500,
    points: [
      [0, 0, 200, 500, 0],
      [50, 0, 400, 500, 1],
      [100, 0, 220, 500, 1],
      [200, 0, 600, 500, 1],
      [300, 0, 600, 500, 2],
    ],
  };
  assert.deepEqual(
    Lab.score(clip, settings).map((n) => [n.kind, n.t]),
    [
      ['touch', 0],
      ['drag', 0.2],
    ],
  );
  const muted = Lab.score(duet(), { ...settings, harmony: false });
  assert.deepEqual(
    muted.map((n) => n.kind),
    ['touch', 'touch'],
  );
});

test('strings sound at lane centers, including skipped lanes in both directions', () => {
  const settings = { ...Lab.defaults('strings'), count: 7 };
  const clip = {
    ratio: 1,
    ms: 500,
    points: [
      [0, 0, 0, 200, 0],
      [80, 0, 100, 300, 1],
      [180, 0, 500, 400, 1],
      [300, 0, 150, 500, 1],
      [400, 0, 150, 500, 2],
    ],
  };
  const notes = Lab.score(clip, settings);
  assert.deepEqual(
    notes.map((n) => n.x),
    [0, 1, 2, 3, 2, 1].map((i) => (i + 0.5) / 7),
  );
  assert.deepEqual(
    notes.map((n) => n.t),
    [0, 0.18, 0.18, 0.18, 0.3, 0.3],
  );
  near(notes[1].brightness, 0.6);
});

test('orbit pulses follow independent clocks and stop after release', () => {
  const settings = { ...Lab.defaults('orbit'), motion: 120 };
  const clip = {
    ratio: 1,
    ms: 2000,
    points: [
      [0, 0, 0, 500, 0],
      [0, 1, 1000, 500, 0],
      [810, 1, 1000, 500, 2],
      [1100, 0, 0, 500, 2],
    ],
  };
  const notes = Lab.score(clip, settings);
  assert.deepEqual(
    notes.filter((n) => n.kind === 'pulse').map((n) => [n.t, n.x]),
    [
      [0.25, 1],
      [0.5, 1],
      [0.75, 1],
      [1, 0],
    ],
  );
});

test('scales span two octaves with distinct pentatonic, minor and continuous tuning', () => {
  const d3 = 146.8323839587038;
  for (const scale of ['penta', 'minor', 'free']) {
    near(Lab.frequency(0, scale), d3);
    near(Lab.frequency(1, scale), 4 * d3);
  }
  near(Lab.frequency(0.2, 'penta'), 184.9972113558172); // F#3
  near(Lab.frequency(0.15, 'minor'), 174.61411571650194); // F3
  near(Lab.frequency(19 / 24, 'free'), 440);
  near(Lab.frequency(0.01, 'free'), d3 * 2 ** 0.02);
});

test('radius and speed can drive pitch and brightness independently', () => {
  const settings = { ...Lab.defaults('ripple'), pitch: 'radius', tone: 'speed', scale: 'free' };
  const clip = {
    ratio: 1,
    ms: 600,
    points: [
      [0, 0, 500, 500, 0],
      [500, 0, 1000, 500, 1],
      [600, 0, 1000, 500, 2],
    ],
  };
  const [center, edge] = Lab.score(clip, settings);
  near(center.brightness, 0);
  near(edge.brightness, 0.7 / 1.55);
  near(edge.hz, 4 * center.hz);
  near(edge.pan, 0.7);
});

for (const mode of ['ripple', 'strings', 'orbit']) {
  test(`${mode} playback matches live input across irregular frame times`, () => {
    const clip = Lab.demo();
    const settings = Lab.defaults(mode);
    const saved = JSON.stringify({ clip, settings });
    const playback = Lab.score(clip, settings);
    const notes = [];
    const live = Lab.engine(settings, clip.ratio, (note) => notes.push(note));
    let frame = 0;
    for (const point of clip.points) {
      while (frame < point[0]) {
        live.advance(frame / 1000);
        frame += frame % 2 ? 41 : 17;
      }
      live.point(point);
    }
    live.advance(clip.ms / 1000 + 2);
    assert.ok(playback.length > 0);
    assert.deepEqual(notes, playback);
    assert.deepEqual(Lab.score(clip, settings), playback);
    assert.equal(JSON.stringify({ clip, settings }), saved);
  });
}

function project() {
  return {
    version: 1,
    name: 'Duet',
    active: 1,
    example: false,
    clip: duet(),
    patches: [Lab.defaults('ripple'), { ...Lab.defaults('strings'), count: 16, voice: 'cloud' }],
  };
}

test('a JSON round trip preserves both patches, active slot and recorded points', () => {
  const original = project();
  const raw = JSON.parse(JSON.stringify(original));
  raw.name = '  Duet  ';
  raw.extra = true;
  raw.patches[0].extra = true;
  raw.clip.extra = true;
  const restored = Lab.project(raw);
  assert.deepEqual(restored, original);
  assert.deepEqual(Lab.project(JSON.parse(JSON.stringify(restored))), original);
});

test('invalid metadata, patch settings and clip bounds are rejected', () => {
  const invalid = [
    { version: 2 },
    { name: '  ' },
    { name: 'x'.repeat(65) },
    { patches: [] },
    ...[
      { mode: 'unknown' },
      { voice: 'unknown' },
      { scale: 'unknown' },
      { count: 8 },
      { pitch: 'z' },
      { tone: 'z' },
      { harmony: 1 },
      { decay: NaN },
      { space: 1.1 },
      { motion: 49 },
      { motion: 176 },
    ].map((patch) => ({
      patches: [{ ...Lab.defaults('ripple'), ...patch }, Lab.defaults('orbit')],
    })),
    ...[{ ratio: 0 }, { ratio: Infinity }, { ms: 399 }, { ms: 30001 }, { points: [] }].map(
      (clip) => ({ clip: { ...duet(), ...clip } }),
    ),
  ];
  for (const change of invalid) {
    assert.throws(
      () => Lab.project({ ...project(), ...change }),
      /Invalid Ripple Lab project/,
      JSON.stringify(change),
    );
  }
});

test('a recording must have ordered, bounded points and balanced fingers', () => {
  const down = [0, 0, 200, 500, 0];
  const up = [400, 0, 200, 500, 2];
  const six = Array.from({ length: 6 }, (_, id) => [0, id, 200, 500, 0]);
  for (const points of [
    [[-1, 0, 200, 500, 0], up],
    [down, [401, 0, 200, 500, 2]],
    [down, [300, 0, 200, 500, 1], [200, 0, 200, 500, 2]],
    [
      [0, 10, 200, 500, 0],
      [400, 10, 200, 500, 2],
    ],
    [[0, 0, 1001, 500, 0], up],
    [[0, 0, 200, -1, 0], up],
    [[0, 0, 200.5, 500, 0], up],
    [down, [200, 0, 200, 500, 3], up],
    [down, down, up],
    [down, up, up],
    [down, [300, 0, 200, 500, 1]],
    [...six, ...six.map((_, id) => [400, id, 200, 500, 2])],
  ]) {
    const raw = project();
    raw.clip.points = points;
    assert.throws(() => Lab.project(raw), /Invalid Ripple Lab project/, JSON.stringify(points));
  }
});

test('a shared link carries rules alone and rejects invalid settings', () => {
  for (const mode of Lab.modes) {
    const instrument = {
      ...Lab.defaults(mode),
      voice: 'cloud',
      tone: 'radius',
      scale: 'free',
      harmony: false,
    };
    const link = Lab.encode({ ...instrument, name: 'My private title', clip: Lab.demo() });
    assert.ok(!link.includes('private') && !link.includes('points'));
    assert.deepEqual(Lab.decode(link), instrument);
    assert.throws(() => Lab.decode(link.replace('cloud', 'invalidVoice')));
    assert.throws(() => Lab.decode(link.replace('false', '1')));
    assert.throws(() => Lab.decode(link + ',unknown'));
  }
});
