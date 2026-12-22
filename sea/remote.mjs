// Signaling stays in the two manually copied strings. No peer connection is
// created until the player asks for a code. No media tracks or TURN servers.
const roomUrl = new URL('./', import.meta.url).href;
const sessions = new Set();
const seaLimit = 16384;
const seaSize = (data) => new TextEncoder().encode(data).byteLength;

function seaCode(desc) {
  const data = btoa(desc.sdp).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
  return (desc.type === 'offer' ? 'SEA1-H.' : 'SEA1-G.') + data;
}
function seaDescription(input, offer) {
  const code = input.trim().replace(/\s/g, '');
  const prefix = offer ? 'SEA1-H.' : 'SEA1-G.';
  if (!code.startsWith(prefix) || code.length > 32768) return;
  try {
    const sdp = atob(code.slice(prefix.length).replaceAll('-', '+').replaceAll('_', '/'));
    const media = sdp.match(/^m=.*/gm);
    if (
      !sdp.startsWith('v=0') ||
      !/^a=candidate:/m.test(sdp) ||
      media?.length !== 1 ||
      !/^m=application .*webrtc-datachannel/.test(media[0])
    )
      return;
    return { type: offer ? 'offer' : 'answer', sdp };
  } catch {}
}
async function seaGather(pc, signal) {
  if (pc.iceGatheringState === 'complete') return;
  await new Promise((resolve) => {
    function finish() {
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      pc.removeEventListener('icegatheringstatechange', changed);
      pc.removeEventListener('signalingstatechange', changed);
      resolve();
    }
    function changed() {
      if (pc.iceGatheringState === 'complete' || pc.signalingState === 'closed') finish();
    }
    const timer = setTimeout(finish, 9500);
    signal.addEventListener('abort', finish, { once: true });
    pc.addEventListener('icegatheringstatechange', changed);
    pc.addEventListener('signalingstatechange', changed);
    changed();
  });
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

function seaLinkDialog(host, room, onChannel) {
  const existing = document.querySelector('dialog.sea-link[open]');
  if (existing) {
    existing.focus();
    return;
  }
  const dialog = document.createElement('dialog');
  dialog.className = 'sea-link';
  dialog.setAttribute('aria-labelledby', 'sea-title');
  dialog.innerHTML = `
  <style>
    dialog.sea-link{color-scheme:dark;background:radial-gradient(ellipse at 0 0,#153c50,transparent 60%),#08182b;color:#eaf7ff;border:1px solid #80e5dc47;border-radius:23px;box-shadow:0 20px 95px #0007;width:min(430px,calc(100vw - 24px));max-width:none;max-height:90dvh;padding:26px;margin:auto;text-align:left;font:14px/1.55 system-ui,sans-serif;box-sizing:border-box;overflow:auto;overscroll-behavior:contain;user-select:text}
    dialog.sea-link::backdrop{background:#01091bc7;backdrop-filter:blur(9px)}
    .sea-link [hidden]{display:none!important}
    .sea-link *{box-sizing:border-box}
    .sea-link .sea-kicker{font-size:10px;letter-spacing:.22em;font-weight:650;color:#8fe5d3}
    .sea-link h2{color:#f6fbff;font-size:24px;letter-spacing:.01em;text-align:left;margin:7px 0 9px;font-weight:550}
    .sea-link p{font:inherit;margin:6px 0 12px;color:#c1d6e4;text-align:left;line-height:1.6}
    .sea-link .sea-url{font-size:12px;display:block;overflow-wrap:anywhere;color:#a4ffde;user-select:all}
    .sea-link button{appearance:none;display:inline-flex;align-items:center;justify-content:center;margin:0;border-radius:10px;border:1px solid #7bbec244;font:inherit;font-weight:550;letter-spacing:0;line-height:1.2;color:#c6f8ec;background:#122d42;min-height:36px;height:auto;padding:7px 13px;cursor:pointer}
    .sea-link button:hover{filter:brightness(1.14)}
    .sea-link button:disabled{opacity:.58;cursor:wait}
    .sea-link .sea-close{position:absolute;top:13px;right:14px;border:none;font:23px/1 Arial,sans-serif;background:transparent;width:38px;height:38px}
    .sea-link .sea-main{font-size:15px;min-height:45px;background:#9cffe0;color:#05292c;border:none;width:100%;margin-top:8px;border-radius:13px}
    .sea-link .sea-mini{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:12px 0 7px;font-weight:550}
    .sea-link textarea{appearance:none;display:block;resize:vertical;width:100%;height:71px;min-height:50px;max-height:150px;background:#030e20a1;border:1px solid #61999863;border-radius:11px;color:#d5f5f5;padding:10px 12px;font:13px/1.45 ui-monospace,monospace;user-select:text;overflow-wrap:anywhere;white-space:pre-wrap}
    .sea-link textarea::placeholder{color:#819dae}
    .sea-link .sea-detail{border-top:1px solid #bfdfea24;margin:15px 0 3px;padding:12px 0 0;color:#aec5d5;font-size:13px}
    .sea-link .sea-check{display:flex;gap:9px;margin:9px 0 4px;align-items:flex-start;cursor:pointer;color:#d8f2fc}
    .sea-link input{accent-color:#9cffe0;width:17px;height:17px;flex:none;margin:2px 0 0}
    .sea-link .sea-status{display:block;color:#a4f6da;margin:12px 0 0;font-size:13px}
    .sea-link .sea-status:empty{display:none}
    .sea-link .sea-status[data-bad="1"]{color:#ffd09c}
    .sea-link :focus-visible{outline:2px solid #adffe8;outline-offset:3px}
    @media(max-width:440px){dialog.sea-link{padding:20px}.sea-link h2{font-size:22px}.sea-link textarea{font-size:16px}}
  </style>
  <button class="sea-close" aria-label="关闭直连窗口" type="button">×</button>
  <div class="sea-kicker">SEA OF SOUND　/　${host ? '01' : '02'}</div>
  <h2 id="sea-title">${host ? '邀请远方的朋友' : '加入朋友的海面'}</h2>
  <p>${host ? '把入口和邀请码私发给一位朋友。对方打开「声音之海」，在「邀请」里选「加入朋友」，再把回信码发给你。' : '粘贴房主的邀请码，生成回信码后私发给房主。房主填好回信码后就能一起演奏。'}</p>
  <div ${host ? '' : 'hidden'}>
    <div class="sea-mini">声音之海入口<button class="sea-copy-url">复制入口</button></div>
    <span class="sea-url"></span>
  </div>
  <div class="sea-in" ${host ? 'hidden' : ''}>
    <div class="sea-mini"><label for="sea-reply">${host ? '朋友的回信码' : '房主的邀请码'}</label><button class="sea-paste">粘贴</button></div>
    <textarea id="sea-reply" spellcheck="false" autocapitalize="off" autocomplete="off" maxlength="32768" placeholder="在这里粘贴完整的${host ? '回信码' : '邀请码'}"></textarea>
  </div>
  <div class="sea-out" hidden>
    <div class="sea-mini"><label for="sea-share">${host ? '你的邀请码' : '你的回信码'}</label><button class="sea-copy">复制</button></div>
    <textarea id="sea-share" readonly autocomplete="off" spellcheck="false"></textarea>
  </div>
  <p class="sea-detail">连接码包含网络地址，只与信任的人交换。只同步演奏数据，不传相机画面或麦克风声音。没有中继服务，不同网络可能无法直连。切换到其他作品会断开连接。</p>
  <div class="sea-settings">
    <label class="sea-check"><input type="checkbox"><span>向 Google STUN 查询公网地址，尝试跨网络连接。勾选后 Google 会看到你的公网地址。</span></label>
  </div>
  <button class="sea-main" type="button">${host ? '生成邀请码' : '生成回信码'}</button>
  <div class="sea-status" role="status" aria-live="polite"></div>
  `;
  const get = (q) => dialog.querySelector(q);
  const action = get('.sea-main'),
    incoming = get('#sea-reply'),
    output = get('#sea-share');
  const out = get('.sea-out'),
    input = get('.sea-in'),
    settings = get('.sea-settings');
  const stun = get('input'),
    status = get('.sea-status');
  if (host) dialog.insertBefore(out, input);
  const urlText = get('.sea-url');
  urlText.textContent = roomUrl;
  get('.sea-copy-url').onclick = async () => {
    try {
      await navigator.clipboard.writeText(roomUrl);
      tell('已复制入口，连接码请单独私发。');
    } catch {
      const selection = window.getSelection();
      selection?.selectAllChildren(urlText);
      tell('请手动复制入口。');
    }
  };
  const controller = new AbortController();
  let pc, channel, socket, deadline, disconnectTimer;
  let active = false,
    done = false,
    prepared = false,
    failed = false;
  const waiting = [];
  function tell(text, bad = false) {
    status.textContent = text;
    status.dataset.bad = bad ? '1' : '0';
  }
  function shutdown() {
    if (done) return;
    done = true;
    clearTimeout(deadline);
    clearTimeout(disconnectTimer);
    controller.abort();
    sessions.delete(shutdown);
    waiting.length = 0;
    if (socket && socket.readyState < 2) socket.close();
    if (channel && channel.readyState !== 'closed') channel.close();
    pc?.close();
    pc = null;
  }
  function fail(text) {
    if (done) return;
    shutdown();
    if (!dialog.open) return;
    failed = true;
    tell(text, true);
    action.hidden = action.disabled = false;
    action.textContent = '重新连接';
  }
  function linked() {
    clearTimeout(deadline);
    active = true;
    if (dialog.open) dialog.close();
  }
  function bridge() {
    // The browser hosts the room. Guest peers only get a guest seat.
    socket = room.connect(false);
    socket.onclose = ({ code }) =>
      fail(code === 4010 ? '房间已满，请稍后再试。' : '房间连接已关闭。');
    socket.onopen = () => {
      if (done) return;
      try {
        for (const data of waiting) socket.send(data);
      } catch {
        return shutdown();
      }
      waiting.length = 0;
      linked();
    };
    socket.onmessage = ({ data }) => {
      if (data.length > seaLimit || channel.bufferedAmount > 262144) return shutdown();
      try {
        channel.send(data);
      } catch {
        shutdown();
      }
    };
    channel.addEventListener('message', ({ data }) => {
      if (
        typeof data !== 'string' ||
        data.length > 4096 ||
        seaSize(data) > 4096 ||
        socket.bufferedAmount > 65536
      )
        return shutdown();
      try {
        if (socket.readyState === 1) socket.send(data);
        else if (socket.readyState === 0 && waiting.length < 16) waiting.push(data);
        else shutdown();
      } catch {
        shutdown();
      }
    });
  }
  function bind(ch) {
    if (done || channel || ch.label !== 'sea-live') {
      ch.close();
      return;
    }
    channel = ch;
    const lost = () => fail('连接已中断，请重新交换连接码。');
    ch.addEventListener('error', lost);
    ch.addEventListener('close', lost);
    let opened = false;
    function open() {
      if (done || opened) return;
      opened = true;
      try {
        if (host) bridge();
        else {
          ch.addEventListener('message', (e) => {
            if (!validPacket(e.data)) {
              e.stopImmediatePropagation();
              shutdown();
            }
          });
          onChannel(ch);
          linked();
        }
      } catch {
        fail('无法打开合奏通道，请重新连接。');
      }
    }
    if (ch.readyState === 'open') open();
    else ch.addEventListener('open', open, { once: true });
  }
  function monitor() {
    const changed = () => {
      if (done) return;
      const state = pc.connectionState;
      const ice = pc.iceConnectionState;
      if (state === 'failed' || ice === 'failed' || state === 'closed')
        return fail('网络未能直连。可重新交换连接码，或在同一屏幕上合奏。');
      if (state === 'disconnected' || ice === 'disconnected') {
        disconnectTimer ??= setTimeout(() => fail('与朋友的连接已中断。'), 8500);
      } else {
        clearTimeout(disconnectTimer);
        disconnectTimer = null;
      }
    };
    pc.onconnectionstatechange = pc.oniceconnectionstatechange = changed;
    pc.ondatachannel = (e) => {
      if (host) e.channel.close();
      else bind(e.channel);
    };
  }
  async function generate() {
    const request = host ? null : seaDescription(incoming.value, true);
    if (!host && !request) {
      tell('请粘贴房主发来的完整邀请码。', true);
      incoming.focus();
      return;
    }
    action.disabled = stun.disabled = true;
    tell(stun.checked ? '正在查询公网地址并生成连接码…' : '正在本机生成连接码…');
    const iceServers = stun.checked ? [{ urls: 'stun:stun.l.google.com:19302' }] : [];
    pc = new RTCPeerConnection({ iceServers, iceCandidatePoolSize: 0 });
    monitor();
    if (host) bind(pc.createDataChannel('sea-live', { ordered: true }));
    else await pc.setRemoteDescription(request);
    if (done) return;
    const description = host ? await pc.createOffer() : await pc.createAnswer();
    if (done) return;
    await pc.setLocalDescription(description);
    if (done) return;
    await seaGather(pc, controller.signal);
    if (done || active) return;
    if (!/^a=candidate:/m.test(pc.localDescription.sdp))
      return fail('没有可用网络地址，请检查浏览器的直连权限。');
    output.value = seaCode(pc.localDescription);
    prepared = true;
    settings.hidden = true;
    out.hidden = false;
    input.hidden = !host;
    action.hidden = !host;
    action.disabled = false;
    action.textContent = '连接朋友';
    tell(
      host
        ? '把邀请码私发给朋友，收到回信后粘贴到下方。'
        : '请把回信码私发给房主，保持这个窗口打开。',
    );
    get('.sea-copy').focus();
  }
  action.onclick = async () => {
    if (failed) {
      dialog.close();
      dialog.remove();
      seaLinkDialog(host, room, onChannel);
      return;
    }
    if (!window.RTCPeerConnection) return tell('这个浏览器不支持直连，请用新版浏览器打开。', true);
    try {
      if (!prepared) return await generate();
      const answer = seaDescription(incoming.value, false);
      if (!host || !answer) {
        tell('请粘贴朋友发来的完整回信码。', true);
        incoming.focus();
        return;
      }
      action.disabled = true;
      tell('正在与朋友建立直连…');
      await pc.setRemoteDescription(answer);
      if (!active && !done)
        deadline = setTimeout(
          () => fail('直连超时。请确认双方仍在页面中。网络受限时可以同屏合奏。'),
          28000,
        );
    } catch {
      fail('没有建立连接，请确认连接码完整并重新生成。');
    }
  };
  get('.sea-paste').onclick = async () => {
    try {
      const value = await navigator.clipboard.readText();
      if (!value || value.length > 32768) throw new Error();
      incoming.value = value.trim();
      tell('已粘贴。');
    } catch {
      incoming.focus();
      tell('请在输入框中手动粘贴。');
    }
  };
  get('.sea-copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(output.value);
      tell('已复制，请私发给朋友并保持此窗口打开。');
    } catch {
      output.focus();
      output.select();
      tell('连接码已选中，请用系统的复制功能。');
    }
  };
  get('.sea-close').onclick = () => dialog.close();
  dialog.addEventListener('keydown', (e) => e.stopPropagation());
  dialog.addEventListener(
    'close',
    () => {
      if (!active) shutdown();
      incoming.value = output.value = '';
      dialog.remove();
    },
    { once: true },
  );
  sessions.add(shutdown);
  document.body.append(dialog);
  dialog.showModal();
}

export function openRemoteHost(room) {
  seaLinkDialog(true, room);
}
export function openRemoteGuest(onChannel) {
  seaLinkDialog(false, null, onChannel);
}
export function remoteActive() {
  return sessions.size > 0;
}

export function closeRemote() {
  for (const shutdown of sessions) shutdown();
  for (const dialog of document.querySelectorAll('dialog.sea-link')) {
    dialog.close();
    dialog.remove();
  }
}
window.addEventListener('pagehide', closeRemote);
