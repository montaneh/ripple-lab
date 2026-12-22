// The host still conducts the original browser room. One WSS connection per
// device transports only instrument events. No peer discovery or media stream.
const endpoint = 'wss://ripple-sea-rooms.sedanhmt.workers.dev/v1/';
const seaLimit = 16384;
const seaSize = (data) => new TextEncoder().encode(data).byteLength;
const validId = (id) => typeof id === 'string' && /^[a-f0-9]{32}$/.test(id);
export function readInvite(hash) {
  const id = new URLSearchParams(hash.replace(/^#/, '')).get('room');
  return validId(id) ? id : null;
}
export function inviteURL(id) {
  if (!validId(id)) throw Error('Invalid invitation');
  const url = new URL('./', import.meta.url);
  url.search = '?live=1';
  url.hash = 'room=' + id;
  return url.href;
}
// The host sends one action or a five-note encounter, never an entire take.
// Reject malformed peer messages before the instrument handles them.
function validPacket(data) {
  if (typeof data !== 'string' || data.length > seaLimit || seaSize(data) > seaLimit) return false;
  const seat = (n) => Number.isInteger(n) && n >= 0 && n < 6;
  const point = (p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);
  const rule = (r) =>
    r &&
    [r.color, r.form, r.pace, r.harmony].every(Number.isFinite) &&
    Array.isArray(r.contour) &&
    r.contour.length === 5 &&
    r.contour.every(Number.isFinite);
  const note = (n) => {
    if (
      !n ||
      !['hand', 'body', 'foot'].includes(n.type) ||
      !seat(n.who) ||
      ![n.t, n.x, n.y, n.power].every(Number.isFinite) ||
      n.t < 0 ||
      n.t > 1e7
    )
      return false;
    const l = n.launch;
    return (
      !l ||
      (Array.isArray(l.players) &&
        l.players.every(seat) &&
        Array.isArray(l.path) &&
        l.path.length === 17 &&
        l.path.every(point) &&
        point(l.foot) &&
        typeof l.kind === 'string' &&
        rule(l.rule))
    );
  };
  let m;
  try {
    m = JSON.parse(data);
  } catch {
    return false;
  }
  switch (m?.op) {
    case 'hello':
      return m.host === false && seat(m.i) && Number.isFinite(m.now);
    case 'sync':
      return Number.isFinite(m.now) && Number.isFinite(m.sent);
    case 'roster':
      return (
        Array.isArray(m.members) && m.members.length <= 6 && m.members.every((x) => x && seat(x.i))
      );
    case 'join':
      return Number.isFinite(m.start) && Number.isFinite(m.now);
    case 'notes':
      return Array.isArray(m.notes) && m.notes.length <= 5 && m.notes.every(note);
    case 'rule':
      return (
        seat(m.owner) &&
        seat(m.other) &&
        (m.rule === null || (typeof m.kind === 'string' && rule(m.rule)))
      );
    default:
      return false;
  }
}

export function openSession({ room, id, onGuest, onReady, onLost, Socket = WebSocket }) {
  if (id && !validId(id)) throw Error('Invalid room');
  const link = new Socket(endpoint + (id ? 'join/' + id : 'create'));
  const seats = new Map();
  let ended = false,
    ready = false,
    last = Date.now();
  const timeout = setTimeout(() => end(4401), 15000);
  const heartbeat = setInterval(() => {
    if (link.readyState !== 1) return;
    if (Date.now() - last > 95000) return end(4401);
    link.send('ping');
  }, 25000);
  function end(code) {
    if (ended) return;
    ended = true;
    clearTimeout(timeout);
    clearInterval(heartbeat);
    for (const seat of seats.values()) seat.close();
    seats.clear();
    if (link.readyState < 2) link.close();
    if (code) onLost(code);
  }
  function established(value) {
    if (ready) return;
    ready = true;
    clearTimeout(timeout);
    onReady(value);
  }
  function send(packet) {
    if (link.readyState !== 1 || ended) return;
    if (link.bufferedAmount > 524288) return end(4401);
    link.send(JSON.stringify(packet));
  }
  link.addEventListener('close', (e) => end(e.code || 1006));
  link.addEventListener('message', (event) => {
    last = Date.now();
    const raw = event.data;
    if (ended || raw === 'pong') {
      event.stopImmediatePropagation();
      return;
    }
    if (id) {
      // This listener precedes the app's onmessage handler.
      if (!validPacket(raw) || (!ready && JSON.parse(raw).op !== 'hello')) {
        event.stopImmediatePropagation();
        return end(4400);
      }
      if (!ready) established(id);
      return;
    }
    if (typeof raw !== 'string' || raw.length > 24000) return end(4400);
    let m;
    try {
      m = JSON.parse(raw);
    } catch {
      return end(4400);
    }
    if (m?.op === 'created' && validId(m.id)) return established(m.id);
    if (!ready || !validId(m?.peer)) return;
    const peer = m.peer,
      seat = seats.get(peer);
    if (m.op === 'joined' && !seat) {
      if (seats.size >= 5) return send({ op: 'drop', peer });
      const player = room.connect(false);
      seats.set(peer, player);
      player.onmessage = ({ data }) => send({ op: 'relay', peer, data });
      player.onclose = () => {
        if (seats.delete(peer)) send({ op: 'drop', peer });
      };
    } else if (m.op === 'left' && seat) {
      seats.delete(peer);
      seat.close();
    } else if (m.op === 'relay' && seat) seat.send(m.data);
  });
  if (id) onGuest(link);
  return { close: () => end() };
}
