'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { setImmediate: drain } = require('node:timers/promises');

const id = '12af'.repeat(8);
const peer = 'b'.repeat(32);
const client = import('../sea/remote.mjs');

test('a single share link opens the sea and keeps the room ID in its fragment', async () => {
  const { inviteURL, readInvite } = await client;
  const url = new URL(inviteURL(id));
  assert.match(url.pathname, /\/sea\/$/);
  assert.ok(!url.search.includes(id));
  assert.equal(url.hash, '#room=' + id);
  assert.equal(readInvite(url.hash), id);
  for (const bad of ['', id.slice(1), id + '1', 'x'.repeat(32), '../create']) {
    assert.equal(readInvite('#room=' + bad), null);
    assert.throws(() => inviteURL(bad));
  }
});

async function session(t, options) {
  const { openSession } = await client;
  const ready = [],
    lost = [],
    messages = [];
  let socket;
  class Socket extends EventTarget {
    constructor(url) {
      super();
      socket = this;
      this.url = new URL(url);
      this.readyState = 1;
    }
    receive(data) {
      this.dispatchEvent(new MessageEvent('message', { data }));
    }
    close(code = 1000) {
      this.readyState = 3;
      this.dispatchEvent(Object.assign(new Event('close'), { code }));
    }
  }
  const handle = openSession({
    ...options,
    Socket,
    onReady: (value) => ready.push(value),
    onLost: (code) => lost.push(code),
    onGuest: (s) => s.addEventListener('message', (e) => messages.push(JSON.parse(e.data))),
  });
  t.after(handle.close);
  return { socket, ready, lost, messages, close: handle.close };
}

test('one socket per browser bridges a new guest into the host’s existing room', async (t) => {
  const { createRoom } = await import('../sea/room.mjs');
  const room = createRoom(() => 1000);
  const player = room.connect();
  t.after(() => player.close());
  const host = await session(t, { room });
  const guest = await session(t, { id });
  assert.equal(host.socket.url.protocol, 'wss:');
  assert.equal(host.socket.url.pathname, '/v1/create');
  assert.equal(guest.socket.url.pathname, '/v1/join/' + id);
  host.socket.send = (raw) => {
    const packet = JSON.parse(raw);
    if (packet.op === 'relay' && packet.peer === peer) guest.socket.receive(packet.data);
  };
  host.socket.receive(JSON.stringify({ op: 'created', id }));
  assert.deepEqual(host.ready, [id]);
  assert.deepEqual(guest.ready, []);
  host.socket.receive(JSON.stringify({ op: 'joined', peer }));
  await drain();
  assert.deepEqual(guest.ready, [id]);
  assert.equal(guest.messages[0].host, false);
  host.socket.receive(JSON.stringify({ op: 'relay', peer, data: '{"op":"ready"}' }));
  await drain();
  assert.equal(guest.messages.find((m) => m.op === 'join').start, 1000);
  host.close();
  assert.equal(host.socket.readyState, 3);
  assert.deepEqual(host.lost, []);
  guest.socket.close(4404);
  assert.deepEqual(guest.lost, [4404]);
});

test('heartbeats and malformed packets never reach guest playback', async (t) => {
  const guest = await session(t, { id });
  guest.socket.receive('pong');
  guest.socket.receive('{"op":"hello","host":false,"i":1,"now":1000}');
  guest.socket.receive('{"op":"notes","notes":[{"type":"hand","who":99}]}');
  assert.deepEqual(
    guest.messages.map((m) => m.op),
    ['hello'],
  );
  assert.deepEqual(guest.lost, [4400]);
  assert.equal(guest.socket.readyState, 3);
});
