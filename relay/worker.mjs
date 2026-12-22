import { DurableObject } from 'cloudflare:workers';

// An invitation can join a live room, never claim its host seat. Only the
// original socket owns that seat. No scores, media or invitation list on disk.
const origin = 'https://montaneh.github.io';
const guestOps = new Set(['ready', 'leave', 'sync', 'hit', 'release', 'rule']);
const hostOps = new Set(['hello', 'roster', 'join', 'sync', 'notes', 'rule']);
const randomID = () => crypto.randomUUID().replaceAll('-', '');
const parse = (data) => {
  try {
    return JSON.parse(data);
  } catch {
    return null;
  }
};

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === '/health') return new Response('Sea of Sound · v1');
    const create = pathname === '/v1/create';
    const join = /^\/v1\/join\/([a-f0-9]{32})$/.exec(pathname);
    if (!create && !join) return new Response(null, { status: 404 });
    if (request.method !== 'GET' || request.headers.get('Origin') !== origin)
      return new Response(null, { status: 403 });
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket')
      return new Response(null, { status: 426 });
    const id = create ? randomID() : join[1];
    return env.ROOMS.getByName(id).fetch('https://room/' + (create ? 'create/' : 'join/') + id, {
      headers: { Upgrade: 'websocket' },
    });
  },
};
function rejectSocket(code, reason) {
  const [client, server] = Object.values(new WebSocketPair());
  server.accept();
  server.close(code, reason);
  return new Response(null, { status: 101, webSocket: client });
}

export class SeaRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    this.rates = new WeakMap();
  }
  one(tag) {
    return this.ctx.getWebSockets(tag).find((s) => s.readyState === 1);
  }
  async fetch(request) {
    const [, action, id] = new URL(request.url).pathname.split('/');
    const host = this.one('host');
    const owner = action === 'create';
    if (!owner && !host) return rejectSocket(4404, 'Room closed');
    if (owner && host) return rejectSocket(4409, 'Room in use');
    if (!owner && this.ctx.getWebSockets('guest').filter((s) => s.readyState === 1).length >= 5)
      return rejectSocket(4410, 'Room full');
    const [client, server] = Object.values(new WebSocketPair());
    const peer = owner ? 'host' : randomID();
    this.ctx.acceptWebSocket(server, owner ? ['host'] : ['guest', peer]);
    server.serializeAttachment({ peer });
    if (owner) {
      await this.ctx.storage.setAlarm(Date.now() + 2 * 60 * 60 * 1000);
      server.send(JSON.stringify({ op: 'created', id }));
    } else {
      host.send(JSON.stringify({ op: 'joined', peer }));
    }
    return new Response(null, { status: 101, webSocket: client });
  }
  webSocketMessage(socket, raw) {
    const { peer } = socket.deserializeAttachment();
    const owner = peer === 'host';
    const now = Math.floor(Date.now() / 1000);
    let meter = this.rates.get(socket);
    if (!meter || meter.now !== now) {
      meter = { now, count: 0 };
      this.rates.set(socket, meter);
    }
    if (
      typeof raw !== 'string' ||
      raw.length > (owner ? 20000 : 4096) ||
      ++meter.count > (owner ? 800 : 65)
    )
      return socket.close(4400, 'Message limit');
    const msg = parse(raw);
    if (!owner) {
      const host = this.one('host');
      if (!host) return socket.close(4404, 'Room closed');
      if (guestOps.has(msg?.op)) host.send(JSON.stringify({ op: 'relay', peer, data: raw }));
      return;
    }
    if (!/^[a-f0-9]{32}$/.test(msg?.peer)) return;
    const dest = this.one(msg.peer);
    if (!dest) return;
    if (msg.op === 'drop') return dest.close(4400, 'Invalid seat');
    if (
      msg.op === 'relay' &&
      typeof msg.data === 'string' &&
      msg.data.length <= 16384 &&
      hostOps.has(parse(msg.data)?.op)
    )
      dest.send(msg.data);
  }
  async webSocketClose(socket) {
    const { peer } = socket.deserializeAttachment();
    if (peer === 'host') {
      for (const guest of this.ctx.getWebSockets('guest')) guest.close(4404, 'Room closed');
      await this.ctx.storage.deleteAlarm();
    } else this.one('host')?.send(JSON.stringify({ op: 'left', peer }));
    if (socket.readyState < 3) socket.close(1000, 'Closed');
  }
  webSocketError(socket) {
    return this.webSocketClose(socket);
  }
  async alarm() {
    for (const s of this.ctx.getWebSockets()) s.close(4408, 'Session expired');
  }
}
