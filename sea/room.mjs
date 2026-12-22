import { Encounters, validateRule } from './encounter.mjs';

const clamp = (value) => Math.min(1, Math.max(0, value));
const gaps = new Map([
  ['hand', 88],
  ['body', 142],
  ['foot', 94],
]);
const combinations = new Set([
  'hand+hand',
  'foot+hand',
  'body+hand',
  'body+foot',
  'foot+foot',
  'body+body',
]);
function trail(path) {
  if (!Array.isArray(path)) return [];
  return path
    .slice(-24)
    .filter((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite))
    .map(([x, y]) => [clamp(x), clamp(y)]);
}

// One clock and one encounter engine per host page. Both the local performer and
// any WebRTC guests go through exactly the same note validation and playback path.
export function createRoom(now = Date.now) {
  const members = new Map();
  const seats = [0, 1, 2, 3, 4, 5];
  let start = null,
    burst = [];
  const duets = new Encounters((notes) => cast({ op: 'notes', notes }));

  function send(peer, packet) {
    const data = JSON.stringify(packet);
    queueMicrotask(() => {
      if (peer.socket.readyState === 1) peer.socket.onmessage?.({ data });
    });
  }
  function cast(packet) {
    for (const peer of members.values()) send(peer, packet);
  }
  function roster() {
    const list = Array.from(members.values(), ({ i, host, ready }) => ({ i, host, ready }));
    cast({ op: 'roster', members: list });
  }
  function leave(peer) {
    peer.ready = false;
    peer.last.clear();
    duets.pause(peer.i);
    if (!Array.from(members.values()).some((other) => other.ready)) {
      start = null;
      burst = [];
    }
  }
  function note(peer, m, time) {
    if (!peer.ready || start === null || time < start) return;
    const t = (time - start) / 1000;
    const dancer = m.dancer === 1 ? 1 : 0;
    const actor = peer.i + ':' + dancer;
    if (m.op === 'release') return duets.release(actor, t, trail(m.path));
    const { type, x, y, power } = m;
    if (!gaps.has(type) || ![x, y, power].every(Number.isFinite)) return;
    const key = dancer + type;
    if (time - (peer.last.get(key) ?? -Infinity) < gaps.get(type)) return;
    peer.last.set(key, time);
    burst = burst.filter((stamp) => time - stamp < 1000);
    if (burst.length >= 84) return;
    burst.push(time);
    const entry = {
      t,
      type,
      x: clamp(x),
      y: clamp(y),
      power: clamp(power),
      actor,
      owner: peer.i,
      who: (peer.i + dancer * 3) % seats.length,
    };
    cast({ op: 'notes', notes: [entry] });
    duets.accept(entry, trail(m.path));
  }
  function receive(peer, data) {
    let m;
    try {
      m = JSON.parse(data);
    } catch {
      return;
    }
    const time = now();
    switch (m?.op) {
      case 'sync':
        if (Number.isFinite(m.sent)) send(peer, { op: 'sync', now: time, sent: m.sent });
        break;
      case 'ready':
        if (peer.ready) return;
        peer.ready = true;
        start ??= time;
        send(peer, { op: 'join', start, now: time });
        roster();
        break;
      case 'leave':
        if (!peer.ready) return;
        leave(peer);
        roster();
        break;
      case 'rule': {
        if (!members.has(m.other)) return;
        const rule = validateRule(m.rule);
        if (m.rule !== null && (!rule || !combinations.has(m.kind))) return;
        const kind = rule ? m.kind : undefined;
        const key = duets.remember(peer.i, m.other, rule, kind);
        cast({ op: 'rule', key, owner: peer.i, other: m.other, rule, kind });
        break;
      }
      case 'hit':
      case 'release':
        note(peer, m, time);
        break;
    }
  }

  function connect(host = true) {
    const peer = { host: !!host, ready: false, last: new Map() };
    const socket = {
      readyState: 1,
      bufferedAmount: 0,
      onopen: null,
      onmessage: null,
      onclose: null,
      send(data) {
        if (socket.readyState !== 1 || typeof data !== 'string' || data.length > 4096) return;
        queueMicrotask(() => {
          if (socket.readyState === 1) receive(peer, data);
        });
      },
      close(code = 1000, reason = '') {
        if (socket.readyState !== 1) return;
        socket.readyState = 3;
        if (members.delete(peer.i)) {
          leave(peer);
          duets.forget(peer.i);
          roster();
        }
        queueMicrotask(() => socket.onclose?.({ code, reason }));
      },
    };
    peer.socket = socket;
    // Match the bridge's asynchronous socket contract, including immediate sends
    // after connect() and a close before the initial handshake has completed.
    queueMicrotask(() => {
      if (socket.readyState !== 1) return;
      const i = seats.find((slot) => !members.has(slot));
      const reserveHost =
        !peer.host &&
        members.size === seats.length - 1 &&
        !Array.from(members.values()).some((p) => p.host);
      if (i === undefined || reserveHost) return socket.close(4010, 'full');
      peer.i = i;
      members.set(i, peer);
      send(peer, { op: 'hello', i, host: peer.host, start: start ?? 0, now: now() });
      roster();
      socket.onopen?.();
    });
    return socket;
  }
  return { connect };
}
