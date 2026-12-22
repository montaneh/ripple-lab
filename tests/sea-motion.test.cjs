'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const load = () => import('../sea/motion.mjs');

function pose({ x = 0.5, hand = 0.16, lift = 0, half = false, handVisible = true } = {}) {
  const joints = [];
  const point = (x, y, visibility = 1) => ({ x, y, visibility });
  joints[11] = point(x + 0.08, 0.3);
  joints[12] = point(x - 0.08, 0.3);
  joints[15] = point(x + hand, 0.35, handVisible ? 0.9 : 0.1);
  joints[16] = point(x - 0.15, 0.5);
  if (!half) {
    joints[23] = point(x + 0.05, 0.59);
    joints[24] = point(x - 0.05, 0.59);
    joints[27] = point(x + 0.05, 0.93 - lift);
    joints[28] = point(x - 0.05, 0.93);
  }
  return joints;
}

async function session() {
  const { createMotionTracker } = await load();
  const notes = [],
    moves = [],
    labels = [];
  const frame = createMotionTracker({
    onMove: (m) => moves.push(m),
    onNote: (n) => notes.push(n),
    onStatus: (s) => labels.push(s),
  });
  let time = 0;
  return { notes, moves, labels, step: (landmarks) => frame(landmarks, (time += 50), 4 / 3) };
}

test('Sea ignores jitter and hidden hands and mirrors a half-body wave', async () => {
  const { notes, moves, labels, step } = await session();
  for (let i = 0; i < 40; i++)
    step(
      pose({
        hand: 0.16 + 0.004 * Math.sin(i),
        lift: 0.002 * Math.sin(i),
        x: 0.5 + 0.002 * Math.sin(i),
      }),
    );
  assert.equal(labels.at(-1), '已识别全身');
  for (let i = 0; i < 20; i++) step(pose({ hand: 0.36, handVisible: false }));
  assert.equal(notes.length, 0);
  for (let i = 0; i < 20; i++) step(pose({ half: true, hand: 0.15 + i * 0.01 }));
  assert.ok(labels.at(-1).includes('半身'));
  assert.ok(notes.length >= 2 && notes.every((n) => n.type === 'hand' && n.x < 0.5));
  assert.ok(moves.at(-1).x < 0.2);
});

test('Sea separates body sway from hand strokes and plays one beat per landing', async () => {
  const { notes, moves, step } = await session();
  for (let i = 0; i < 40; i++) step(pose({ x: 0.5 + Math.sin(i / 6) * 0.11 }));
  assert.ok(notes.length >= 3 && notes.every((n) => n.type === 'body'));
  assert.ok(moves.some((m) => m.lean < -0.6) && moves.some((m) => m.lean > 0.6));
  step(null);
  notes.length = 0;
  for (let i = 0; i < 3; i++) {
    for (const lift of [0, 0.02, 0.05, 0.09, 0.04, 0.01, 0, 0, 0]) step(pose({ lift }));
  }
  assert.deepEqual(
    notes.map((n) => n.type),
    ['foot', 'foot', 'foot'],
  );
});

test('Sea keeps two performers distinct when the pose list reverses', async () => {
  const { notes, labels, step } = await session();
  const lifts = [0, 0.02, 0.05, 0.09, 0.04, 0.01, 0, 0, 0];
  for (let i = 0; i < 18; i++) {
    const left = pose({ x: 0.74, lift: lifts[i % 9] });
    const right = pose({ x: 0.28, hand: 0.1 + i * 0.012 });
    step(i % 2 ? [right, left] : [left, right]);
  }
  assert.match(labels.at(-1), /两人/);
  assert.deepEqual(
    notes.filter((n) => n.type === 'foot').map((n) => n.dancer),
    [0, 0],
  );
  const waves = notes.filter((n) => n.type === 'hand');
  assert.ok(waves.length >= 2 && waves.every((n) => n.dancer === 1));
});

function mediaSimulation(t) {
  const setup = (key, value) => {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else delete globalThis[key];
    });
  };
  const camera = Object.assign(new EventTarget(), {
    stops: 0,
    stop() {
      this.stops++;
    },
  });
  const video = { pause() {}, play: () => new Promise(() => {}) };
  const stream = { getTracks: () => [camera] };
  const requests = [],
    statuses = [];
  let grant, deny;
  const permission = new Promise((resolve, reject) => {
    grant = () => resolve(stream);
    deny = reject;
  });
  setup(
    'document',
    Object.assign(new EventTarget(), {
      hidden: false,
      documentElement: { hasAttribute: () => false },
      createElement: () => video,
    }),
  );
  setup('window', new EventTarget());
  setup('navigator', {
    mediaDevices: {
      getUserMedia: (options) => {
        requests.push(options);
        return permission;
      },
    },
  });
  const ctrl = new AbortController();
  const settings = {
    onMove() {},
    onNote() {},
    onStatus: (label) => statuses.push(label),
    signal: ctrl.signal,
  };
  return { camera, video, grant, deny, settings, requests, ctrl, statuses };
}

test('Sea skips camera requests on a cancelled activation', async (t) => {
  const { openMotion } = await load();
  const { settings, requests, ctrl } = mediaSimulation(t);
  ctrl.abort();
  await assert.rejects(openMotion(settings), { name: 'AbortError' });
  assert.equal(requests.length, 0);
});

test('Sea cancellation closes the camera even if permission arrives after switching tabs', async (t) => {
  const { openMotion } = await load();
  const { settings, requests, ctrl, grant, camera, video, statuses } = mediaSimulation(t);
  const active = openMotion(settings);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].audio, false);
  ctrl.abort();
  await assert.rejects(active, { name: 'AbortError' });
  grant();
  await Promise.resolve();
  assert.equal(camera.stops, 1);
  assert.equal(video.srcObject, null);
  assert.deepEqual(statuses, ['体感已关闭']);
});

test('Sea stops pending video playback on panel change and handles duplicate cleanup', async (t) => {
  const { openMotion } = await load();
  const { settings, ctrl, grant, camera, video, statuses } = mediaSimulation(t);
  const active = openMotion(settings);
  grant();
  await Promise.resolve();
  assert.ok(video.srcObject);
  window.dispatchEvent(new Event('ripple:leave'));
  ctrl.abort();
  await assert.rejects(active, { name: 'AbortError' });
  assert.equal(camera.stops, 1);
  assert.equal(video.srcObject, null);
  assert.deepEqual(statuses, ['体感已关闭']);
});

test('Sea reports permission denial without loading model assets', async (t) => {
  const { openMotion } = await load();
  const { settings, deny } = mediaSimulation(t);
  const active = openMotion(settings);
  deny(new DOMException('denied', 'NotAllowedError'));
  await assert.rejects(active, /未获相机权限/);
});
