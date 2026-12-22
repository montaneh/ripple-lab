'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');

const drain = () => new Promise((resolve) => setImmediate(resolve));
const gesture = (type, extra = {}) => ({ op: 'hit', type, x: 0.4, y: 0.6, power: 0.7, ...extra });
async function setup(t) {
  const { createRoom } = await import('../sea/room.mjs');
  let time = 10000;
  const room = createRoom(() => time);
  function connect(host) {
    const socket = room.connect(host);
    t.after(() => socket.close());
    const log = [];
    socket.onopen = () => log.push({ op: 'open' });
    socket.onmessage = ({ data }) => log.push(JSON.parse(data));
    socket.onclose = ({ code }) => log.push({ op: 'closed', code });
    const packets = (op) => log.filter((m) => m.op === op);
    const notes = () => packets('notes').flatMap((m) => m.notes);
    return {
      socket,
      log,
      packets,
      notes,
      phrases: () =>
        notes()
          .filter((note) => note.launch)
          .map((note) => note.launch),
      send: (m) => socket.send(JSON.stringify(m)),
    };
  }
  return {
    connect,
    advance: (ms) => {
      time += ms;
    },
  };
}

test('browser seat opens asynchronously and a late guest joins the same take', async (t) => {
  const { connect, advance } = await setup(t);
  const host = connect();
  assert.equal(host.socket.readyState, 1);
  assert.deepEqual(host.log, []);
  host.send({ op: 'ready' });
  await drain();
  assert.deepEqual(
    host.log.map((m) => m.op),
    ['open', 'hello', 'roster', 'join', 'roster'],
  );
  advance(1200);
  const guest = connect(false);
  guest.send({ op: 'sync', sent: 13000 });
  guest.send({ op: 'ready' });
  guest.send({ op: 'ready' });
  await drain();
  assert.deepEqual(guest.log[1], { op: 'hello', i: 1, host: false, now: 11200, start: 10000 });
  assert.deepEqual(guest.packets('join'), [{ op: 'join', now: 11200, start: 10000 }]);
  assert.deepEqual(guest.packets('sync'), [{ op: 'sync', now: 11200, sent: 13000 }]);
  assert.equal(host.packets('sync').length, 0);
  assert.deepEqual(host.log.at(-1).members, [
    { i: 0, host: true, ready: true },
    { i: 1, host: false, ready: true },
  ]);
  guest.send(gesture('foot'));
  await drain();
  assert.equal(host.notes()[0].t, 1.2);
  assert.deepEqual(host.notes(), guest.notes());
});

test('one device distinguishes two dancers and remembers a phrase across takes', async (t) => {
  const { connect, advance } = await setup(t);
  const host = connect();
  host.send({ op: 'ready' });
  await drain();
  advance(7000);
  function draw(path, dancer = 0) {
    host.send(gesture('foot'));
    host.send(gesture('hand', { dancer, path }));
    host.send({ op: 'release', dancer });
  }
  draw([
    [0, 0.6],
    [0.7, 0.1],
  ]);
  await drain();
  const [first] = host.phrases();
  assert.equal(first.solo, true);
  assert.equal(first.kind, 'foot+hand');
  assert.equal(first.recall, false);
  assert.equal(first.path.length, 17);
  assert.equal(host.notes().filter((n) => n.pair).length, 5);
  host.send({ op: 'rule', other: 0, kind: first.kind, rule: first.rule });
  host.send({ op: 'leave' });
  host.send({ op: 'ready' });
  draw(
    [
      [0.8, 0.2],
      [0.5, 0.15],
    ],
    1,
  );
  await drain();
  const second = host.phrases()[1];
  assert.equal(second.solo, false);
  assert.deepEqual([second.whoFoot, second.whoHand], [0, 3]);
  assert.equal(second.recall, true);
  assert.deepEqual(second.rule, first.rule);
  assert.notDeepEqual(second.path, first.path);
  assert.equal(host.notes().at(-5).t, 0.025);
  host.send({ op: 'rule', other: 0, rule: null });
  advance(1200);
  draw([]);
  await drain();
  assert.equal(host.phrases()[2].recall, false);
});

test('all peers hear the same encounter, and reconnecting does not inherit lost seats', async (t) => {
  const { connect, advance } = await setup(t);
  const host = connect(),
    guest = connect(false);
  host.send({ op: 'ready' });
  guest.send({ op: 'ready' });
  host.send(gesture('body'));
  guest.send(gesture('foot'));
  await drain();
  assert.deepEqual(host.notes(), guest.notes());
  const [phrase] = guest.phrases();
  assert.deepEqual(phrase.players, [1, 0]);
  assert.equal(phrase.solo, false);
  guest.send({ op: 'rule', other: 0, kind: phrase.kind, rule: phrase.rule });
  await drain();
  assert.equal(host.packets('rule')[0].owner, 1);
  guest.socket.close();
  guest.send(gesture('body'));
  const replacement = connect(false);
  replacement.send({ op: 'ready' });
  advance(200);
  host.send(gesture('body'));
  replacement.send(gesture('foot'));
  await drain();
  assert.equal(replacement.log[1].i, 1);
  assert.equal(replacement.phrases()[0].recall, false);
  assert.equal(guest.log.at(-1).op, 'closed');
});

test('guest messages cannot forge players, inject rules, or bypass note validation', async (t) => {
  const { connect } = await setup(t);
  const host = connect(),
    guest = connect(false);
  host.send({ op: 'ready' });
  guest.send(gesture('foot'));
  guest.send({ op: 'ready' });
  for (const msg of [
    null,
    'no',
    [],
    { op: 'notes', notes: [{ t: 2 }] },
    { op: 'rule', other: 0, rule: {} },
    { op: 'rule', other: 42, rule: null },
    gesture('unknown'),
    gesture('foot', { x: null }),
    gesture('hand', { extra: 'x'.repeat(4097) }),
  ])
    guest.send(msg);
  guest.socket.send('{');
  guest.socket.send(new Uint8Array());
  await drain();
  assert.deepEqual(host.notes(), []);
  assert.deepEqual(host.packets('rule'), []);
  guest.send(
    gesture('foot', { owner: 0, who: 0, actor: '0:0', dancer: 7, x: 3, y: -1, power: 20, t: 172 }),
  );
  guest.send(gesture('foot'));
  guest.send(gesture('hand', { path: [null, 'x', [1], [null, 2], [-3, 4]] }));
  guest.send({ op: 'release', path: [[9, 4]] });
  await drain();
  assert.deepEqual(host.notes()[0], {
    actor: '1:0',
    owner: 1,
    who: 1,
    t: 0,
    type: 'foot',
    x: 1,
    y: 0,
    power: 1,
  });
  assert.equal(host.notes().filter((n) => n.type === 'foot').length, 1);
  assert.ok(
    host
      .phrases()[0]
      .path.flat()
      .every((v) => Number.isFinite(v) && v >= 0 && v <= 1),
  );
});

test('six-seat limit, cancelled connection, and asynchronous closure are deterministic', async (t) => {
  const { connect } = await setup(t);
  const host = connect();
  const cancelled = connect(false);
  cancelled.socket.close();
  cancelled.socket.close();
  const guests = Array.from({ length: 6 }, () => connect(false));
  await drain();
  assert.deepEqual(cancelled.log, [{ op: 'closed', code: 1000 }]);
  assert.equal(host.log.at(-1).members.length, 6);
  assert.deepEqual(guests.at(-1).log, [{ op: 'closed', code: 4010 }]);
  assert.equal(guests.at(-1).socket.readyState, 3);
});
