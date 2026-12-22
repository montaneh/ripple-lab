'use strict';

// Manual deployment check: node tests/sea-live.cjs (requires ws).
// This opens a real ephemeral room. Never print the invitation or peer IDs.
const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');
const WebSocket = require('ws');
const endpoint = (process.env.SEA_ENDPOINT || 'wss://ripple-sea-rooms.sedanhmt.workers.dev')
  .replace(/\/+$/, '')
  .replace(/\/v1$/, '');
const sockets = new Set();
const seats = new Map();
let failure,
  phase = 'create room';

function open(route, receive, expired = false) {
  const ws = new WebSocket(endpoint + '/v1/' + route, {
    origin: 'https://montaneh.github.io',
    handshakeTimeout: 10000,
  });
  sockets.add(ws);
  ws.on('message', (raw) => {
    try {
      receive(JSON.parse(raw.toString()));
    } catch {
      failure = 'unexpected message';
    }
  });
  ws.on('error', (err) => {
    // An expired room can reject the upgrade or close a newly upgraded socket.
    if (expired && /Unexpected server response: (403|404|410)\b/.test(err.message)) {
      ws.rejected = true;
    } else {
      failure = 'connection failed';
    }
  });
  ws.on('close', (code) => {
    ws.closeCode = code;
  });
  return ws;
}

async function until(step, ready) {
  phase = step;
  const deadline = Date.now() + 12000;
  while (!failure && !ready()) {
    if (Date.now() >= deadline) throw Error('timeout');
    await delay(15);
  }
  if (failure) throw Error(failure);
}

const send = (socket, data) => socket.send(JSON.stringify(data));
const hit = (type) => ({ op: 'hit', type, x: 0.4, y: 0.6, power: 0.75 });

async function check() {
  const { createRoom } = await import('../sea/room.mjs');
  const room = createRoom();
  const player = room.connect();
  const local = [],
    remote = [];
  player.onmessage = ({ data }) => local.push(JSON.parse(data));
  let id, departed;
  try {
    const host = open('create', (m) => {
      if (m.op === 'created') {
        assert.match(m.id, /^[a-f0-9]{32}$/);
        id = m.id;
      } else if (m.op === 'joined') {
        const peer = m.peer;
        assert.ok(peer != null && !seats.has(peer));
        const seat = room.connect(false);
        seats.set(peer, seat);
        seat.onmessage = ({ data }) => {
          if (host.readyState === WebSocket.OPEN) send(host, { op: 'relay', peer, data });
        };
      } else if (m.op === 'relay') {
        seats.get(m.peer).send(m.data);
      } else if (m.op === 'left') {
        seats.get(m.peer).close();
        seats.delete(m.peer);
        departed = m.peer;
      }
    });
    await until('create room', () => id);
    const path = 'join/' + id;
    const guest = open(path, (m) => remote.push(m));
    send(player, { op: 'ready' });
    await until('automatic guest hello', () => remote.some((m) => m.op === 'hello'));
    const hello = remote.find((m) => m.op === 'hello');
    assert.equal(hello.host, false);
    const [firstPeer] = seats.keys();
    send(guest, { op: 'ready' });
    const join = (log) => log.find((m) => m.op === 'join');
    await until('shared clock', () => join(local) && join(remote));
    assert.equal(join(local).start, join(remote).start);

    const notes = (log) => log.flatMap((m) => (m.op === 'notes' ? m.notes : []));
    send(player, hit('foot'));
    await until('host to guest', () =>
      notes(remote).some((n) => n.type === 'foot' && n.owner === 0),
    );
    send(guest, hit('hand'));
    send(guest, { op: 'release' });
    await until('guest to host', () =>
      notes(local).some((n) => n.type === 'hand' && n.owner === hello.i),
    );
    await until('shared five-note phrase', () => notes(remote).filter((n) => n.pair).length === 5);
    assert.deepEqual(notes(remote), notes(local));
    const launch = notes(remote).find((n) => n.launch).launch;
    assert.equal(launch.kind, 'foot+hand');
    assert.equal(launch.solo, false);
    assert.deepEqual(new Set(launch.players), new Set([0, hello.i]));
    console.log(
      'PASS guest joined, shared clock, bidirectional notes and identical five-note phrase',
    );

    guest.close(1000);
    await until('guest departure', () => departed === firstPeer && seats.size === 0);
    let joinedAgain = false;
    const second = open(path, (m) => {
      if (m.op === 'hello') joinedAgain = true;
    });
    await until('rejoin live room', () => joinedAgain);
    host.close(1000);
    await until('host ends room', () => second.closeCode && host.closeCode);
    let admitted = false;
    const stale = open(
      path,
      (m) => {
        if (m.op === 'hello') admitted = true;
      },
      true,
    );
    await until('expired link', () => stale.rejected || stale.closeCode || admitted);
    assert.ok(!admitted && (stale.rejected || stale.closeCode !== 1006));
    console.log('PASS guest departure, rejoin, host shutdown and expired invitation');
  } finally {
    for (const seat of seats.values()) seat.close();
    player.close();
    for (const ws of sockets) if (ws.readyState !== WebSocket.CLOSED) ws.terminate();
  }
}

check().catch((err) => {
  const reason = failure || (err.message === 'timeout' ? 'timeout' : 'unexpected response');
  console.error('FAIL ' + phase + ' (' + reason + ')');
  process.exitCode = 1;
});
