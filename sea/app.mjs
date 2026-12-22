import { prepareSound } from './sound.mjs';
import { createRoom } from './room.mjs';
import { openRemoteHost, openRemoteGuest, closeRemote, remoteActive } from './remote.mjs';
import { validateRule } from './encounter.mjs';
const $ = (q) => document.querySelector(q);
const show = (el, on = true) => (el.hidden = !on);
const clamp = (n, l = 0, h = 1) => Math.min(h, Math.max(l, n));
const colors = ['#9bffde', '#ffbc94', '#d4aeff', '#9acaff', '#ffafce', '#cdec89'];
const pads = [...document.querySelectorAll('.pad')],
  keys = pads.map((p) => p.dataset.key);
const begin = $('#begin'),
  help = $('#help'),
  save = $('#save'),
  replay = $('#replay');
const touch = matchMedia('(pointer:coarse)').matches;
const label = (s) => ($('#begin span').textContent = s);
const padLabel = (i, s) => (pads[i].querySelector('small').textContent = s);
const feedback = (m, delay = 2150) => {
  const n = $('#notice');
  n.textContent = m;
  show(n);
  clearTimeout(feedback.timer);
  feedback.timer = setTimeout(() => show(n, false), delay);
};
const setLabels = (pose) => {
  padLabel(0, pose ? '在空中划动' : '拖动海面');
  padLabel(1, pose ? '身体左右摆' : touch ? '点这里摇摆' : '左右方向键');
  padLabel(2, pose ? '抬脚再落下' : touch ? '轻点海面' : '轻点或空格');
};
setLabels(false);

const room = createRoom();
let remote = false,
  turn = 0,
  cameraRequest;
const away = () => document.hidden || document.documentElement.hasAttribute('data-lab-away');
const end = $('#end'),
  bare = $('#bare'),
  pin = $('#pin'),
  loose = $('#loose'),
  example = $('#example');
const membersHere = () => members.filter((m) => m.ready);
const localKey = 'sea.duet.melodies.v1';
const targetNames = { hand: '挥手', foot: '踏步', body: '摇摆' };
let me = 0,
  host = false,
  online = false,
  conn,
  offset = 0,
  best = Infinity,
  members = [];
let audio,
  muted = false,
  loading = false,
  stage = 'idle',
  motion,
  bareOn = false;
let sourceTime = 0,
  t = 0,
  position = 0,
  playAt = 0,
  score = [],
  traces = [],
  queue = [],
  length = 0,
  start = 0;
let x = 0.5,
  y = 0.5,
  lean = 0,
  direction = 0,
  walk = 0,
  side = 1,
  handX = 0.32,
  handY = 0.52,
  footX = 0.41;
let latest = null,
  other = 0,
  books = [],
  selected = new Map(),
  needJoin = false,
  demo = false;
try {
  const list = JSON.parse(localStorage.getItem(localKey) || '[]');
  if (Array.isArray(list))
    books = list.filter((b) => b && validateRule(b.rule) && typeof b.name === 'string');
} catch {}
const playSecs = () =>
  stage === 'replay'
    ? (performance.now() - playAt) / 1000
    : stage === 'live'
      ? (Date.now() + offset - start) / 1000
      : 0;
const fmt = (s) =>
  String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(Math.floor(s % 60)).padStart(2, '0');
function emit(d) {
  if (conn?.readyState !== 1 && conn?.readyState !== 'open') return;
  try {
    conn.send(JSON.stringify(d));
  } catch {
    conn.close();
  }
}
function sync() {
  emit({ op: 'sync', sent: Date.now() });
}
function connect(channel, guest = false) {
  if (conn) {
    conn.onmessage = conn.onclose = null;
    conn.close();
  }
  remote = guest;
  online = false;
  needJoin = false;
  members = [];
  selected.clear();
  conn = channel;
  conn.onmessage = ({ data }) => {
    let m;
    try {
      m = JSON.parse(data);
    } catch {
      return;
    }
    if (!m || typeof m !== 'object' || conn !== channel) return;

    if (m.op === 'hello') {
      me = m.i;
      host = !guest && m.host;
      online = true;
      other = me;
      offset = m.now - Date.now();
      best = Infinity;
      sync();
      setTimeout(sync, 200);
      setTimeout(sync, 600);
      show($('#camera'), host);
      ui();
    } else if (m.op === 'sync') {
      const rtt = Date.now() - m.sent;
      if (rtt < best) {
        best = rtt;
        offset = m.now + rtt * 0.5 - Date.now();
      }
    } else if (m.op === 'roster') {
      members = m.members;
      selected.forEach((v, k) => {
        if (!members.some((m) => m.i === k)) selected.delete(k);
      });
      if (!members.some((m) => m.i === other)) other = me;
      const crew = $('#crew');
      crew.replaceChildren();
      for (const p of members.slice().sort((a, b) => Number(b.i === me) - Number(a.i === me))) {
        const d = document.createElement('i');
        d.className = 'dot';
        d.style.color = colors[p.i];
        crew.append(d);
      }
      crew.append(
        members.length === 1
          ? '本机演奏'
          : members.length + ' 台设备' + (membersHere().length > 1 ? ' 正在合奏' : ' 已连接'),
      );
      $('#inviteLabel').textContent = members.length > 1 ? '合奏中' : '邀请';
      show($('#invite .long'), members.length === 1);
      ui();
    } else if (m.op === 'join' && needJoin) {
      if (away()) {
        needJoin = false;
        emit({ op: 'leave' });
        ui();
        return;
      }
      needJoin = false;
      start = m.start;
      sourceTime = Math.max(0, (Date.now() + offset - start) / 1000);
      position = sourceTime;
      t = 0;
      length = 0;
      score = [];
      queue = [];
      traces = [];
      latest = null;
      stage = 'live';
      audio.start(0, bareOn, Infinity, sourceTime);
      ui();
      pending.splice(0).forEach((f) => f());
    } else if (m.op === 'notes' && stage === 'live') {
      const notes = m.notes
        .filter((e) => e.t >= sourceTime - 0.12)
        .map((e) => ({ ...e, t: Math.max(0, e.t - sourceTime) }));
      score.push(...notes);
      queue.push(...notes);
      queue.sort((a, b) => a.t - b.t);
      tick();
    } else if (m.op === 'rule' && (m.owner === me || m.other === me)) {
      other = m.owner === me ? m.other : m.owner;
      if (m.rule) {
        const table = selected.get(other) || new Map();
        table.set(m.kind, m.rule);
        selected.set(other, table);
      } else selected.delete(other);
      if (m.owner !== me)
        feedback(m.rule ? '朋友留住了一句，再动一次听听' : '你们又可以自由变化了');
      options();
    }
  };
  conn.onclose = (e) => {
    online = false;
    needJoin = false;
    if (stage === 'live') finish();
    if (guest) {
      connect(room.connect());
      feedback('合奏已断开，可以继续本机演奏');
    } else $('#crew').textContent = '连接已结束';
    ui();
  };
}
function options() {
  const active = selected.has(other);
  show(pin, stage === 'live' && !!latest && !demo);
  show(loose, stage === 'live' && active);
  if (latest && pin.hidden === false) {
    const same = books.some((b) => JSON.stringify(b.rule) === JSON.stringify(latest.rule));
    pin.textContent = same ? '★　已收藏' : '☆　留住这句';
    pin.disabled = same;
  }
}
function ui() {
  const live = stage === 'live',
    idle = stage === 'idle',
    done = stage === 'done',
    replaying = stage === 'replay';
  document.body.classList.toggle('ended', done || replaying);
  show(begin, idle || done);
  begin.disabled = loading || needJoin || !online;
  label(!online ? '连接中…' : loading ? '载入声音…' : done ? '再演奏' : '自由探索');
  show(end, live);
  show($('#pads'), idle || live);
  show(replay, done || replaying);
  replay.textContent = replaying ? '停止回放' : '回放';
  show(save, done);
  show(bare, !idle && !demo);
  show(example, idle);
  show($('#library'), !demo);
  help.textContent = idle
    ? '轻点水面，再画一道弧。或者，按你自己的方式来。'
    : done
      ? '收尾后可回放、保存。再演奏会开启新的一段。'
      : demo
        ? '示范 · 一个脚步遇见一道弧线'
        : replaying
          ? '正在回放'
          : '';
  $('#duration').textContent = idle ? '自由合奏' : live ? '演奏中' : done ? fmt(length) : '回放中';
  options();
}
async function prepare() {
  if (audio) return true;
  if (loading) return false;
  loading = true;
  ui();
  try {
    audio = await prepareSound();
    audio.setVolume(muted ? 0 : 0.88);
    return true;
  } catch (e) {
    pending.length = 0;
    console.error(e);
    feedback('音频加载失败，请再试一次');
    return false;
  } finally {
    loading = false;
    ui();
  }
}

async function enter() {
  const ticket = turn;
  if (!online || needJoin || !(await prepare()) || ticket !== turn || away()) return;
  if (stage === 'live' || stage === 'replay') return;
  needJoin = true;
  ui();
  emit({ op: 'ready' });
}
begin.onclick = enter;
bare.onclick = () => {
  bareOn = !bareOn;
  bare.setAttribute('aria-pressed', String(bareOn));
  audio?.setBare(bareOn);
};
function finish() {
  if (stage !== 'live') return;
  emit({ op: 'leave' });
  length = Math.max(
    1,
    playSecs() - sourceTime + 0.65,
    score.reduce((n, e) => Math.max(n, e.t + 1.55), 0),
  );
  score.sort((a, b) => a.t - b.t);
  stop();
  stage = 'done';
  ui();
}
function stop() {
  audio?.stop();
  if (motion) motion();
  traces = [];
  queue = [];
  direction = 0;
  lean = walk = 0;
  x = y = 0.5;
}
end.onclick = finish;
function playBack(events, duration, base = 0, showcase = false) {
  demo = showcase;
  playAt = performance.now();
  stage = 'replay';
  position = duration;
  queue = [...events].sort((a, b) => a.t - b.t);
  traces = [];
  audio.start(0, showcase || bareOn, duration, base);
  ui();
  tick();
}
function back() {
  stop();
  stage = demo ? 'idle' : 'done';
  if (demo) audio?.setBare(bareOn);
  demo = false;
  ui();
}
replay.onclick = () => (stage === 'replay' ? back() : playBack(score, length, sourceTime));
function tick() {
  if (stage !== 'live' && stage !== 'replay') return;
  t = playSecs() - (stage === 'live' ? sourceTime : 0);
  if (stage === 'replay' && t >= position) {
    back();
    return;
  }
  while (queue.length && queue[0].t <= t + 0.004) {
    const e = queue.shift();
    if (e.launch && !demo && stage === 'live' && e.launch.players.includes(me)) {
      latest = e.launch;
      other = latest.players.find((w) => w !== me) ?? me;
      options();
    }
    let p = pads[keys.indexOf(e.type)];
    p.classList.add('hit');
    clearTimeout(p.timer);
    p.timer = setTimeout(() => p.classList.remove('hit'), 180);
    if (t - e.t < 0.65) audio.play(e);
    if (e.type === 'foot') walk = 1;
    if (stage === 'replay' && !demo && e.type === 'body') lean = e.x * 2 - 1;
    traces.push(e);
  }
  traces = traces.filter((e) => e.t >= t - (e.launch ? 3.5 : 2));
}
async function download(button, a, b, events, origin, mix) {
  button.disabled = true;
  try {
    feedback('正在合成这段音乐…', 5000);
    const blob = await audio.exportWav(
      events.filter((e) => e.t >= a && e.t < b).map((e) => ({ ...e, t: e.t - a })),
      mix,
      b - a,
      origin + a,
    );
    const link = document.createElement('a');
    link.download = '声音之海-' + (mix ? '动作-' : '') + Date.now() + '-' + Math.round(a) + 's.wav';
    link.href = URL.createObjectURL(blob);
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    feedback('已生成音乐文件');
  } catch (e) {
    console.error(e);
    feedback('合成未完成，请再试一次');
  } finally {
    button.disabled = false;
  }
}
save.onclick = () => {
  const dur = length,
    events = score,
    origin = sourceTime,
    mix = bareOn;
  if (dur <= 180) return download(save, 0, dur, events, origin, mix);
  const d = $('#downloads');
  d.replaceChildren();
  for (let a = 0; a < dur; a += 172.8) {
    const b = Math.min(a + 172.8, dur),
      button = document.createElement('button');
    button.textContent = fmt(a) + ' – ' + fmt(b) + '  ↓';
    button.onclick = () => download(button, a, b, events, origin, mix);
    d.append(button);
  }
  $('#parts').showModal();
};
function persist() {
  try {
    localStorage.setItem(localKey, JSON.stringify(books));
    return true;
  } catch {
    return false;
  }
}
pin.onclick = () => {
  if (!latest) return;
  const name = latest.kind
    .split('+')
    .map((i) => targetNames[i])
    .join(' × ');
  books.unshift({ rule: latest.rule, kind: latest.kind, name, stamp: Date.now() });
  const saved = persist();
  emit({ op: 'rule', other, rule: latest.rule, kind: latest.kind });
  feedback(
    saved ? '已收藏。再试一次「' + name + '」，让它变奏。' : '本次已记住，浏览器未能永久保存',
  );
  options();
};
loose.onclick = () => {
  emit({ op: 'rule', other, rule: null });
  feedback('让下次相遇重新生长');
};
function shelf() {
  const people = $('#choose');
  people.replaceChildren();
  const select = document.createElement('select');
  select.setAttribute('aria-label', '应用给谁');
  const candidates = members.slice().sort((a, b) => Number(a.i === me) - Number(b.i === me));
  for (const m of candidates)
    select.add(
      new Option(
        m.i === me ? '这台设备（含面对面）' : '与设备 ' + (m.i + 1) + ' 合奏',
        String(m.i),
      ),
    );
  if (candidates.length > 1) people.append(select);
  select.value = String(other === me && candidates.length === 2 ? candidates[0].i : other);
  const l = $('#list');
  l.replaceChildren();
  $('#libraryIntro').textContent = books.length
    ? '点一句带回演奏。相同的动作组合会再次奏出这句，其余组合仍能探索新声音。'
    : '演奏时按「留住这句」，在本机记住音色、节奏和旋律走向。';
  for (const item of books) {
    const r = document.createElement('div'),
      b = document.createElement('button'),
      d = document.createElement('button'),
      i = document.createElement('i');
    i.style.background = 'hsl(' + Math.round(item.rule.color * 360) + ' 89% 77%)';
    b.className = 'melody';
    b.append(i, item.name);
    b.title = new Date(item.stamp).toLocaleString();
    b.onclick = () => {
      other = Number(select.value);
      emit({ op: 'rule', other, rule: item.rule, kind: item.kind || 'foot+hand' });
      $('#shelf').close();
      feedback('已选中「' + item.name + '」，试试下一次相遇');
    };
    d.textContent = '×';
    d.className = 'remove';
    d.setAttribute('aria-label', '取消收藏');
    d.onclick = () => {
      books = books.filter((obj) => obj !== item);
      persist();
      shelf();
      options();
    };
    r.append(b, d);
    l.append(r);
  }
}
$('#library').onclick = () => {
  shelf();
  $('#shelf').showModal();
};

const last = {},
  camPaths = [[], []];
function hit({ type, x, y, power, dancer = 0 }, path = []) {
  if (stage !== 'live' || !audio || !online) return false;
  const now = performance.now();
  const key = dancer + type;
  if (now - (last[key] ?? -1000) < { hand: 100, body: 154, foot: 107 }[type]) return false;
  last[key] = now;
  emit({ op: 'hit', type, x, y, power, dancer, path: path.slice(-22) });
  return true;
}
function pad(i, sign) {
  if (stage === 'idle') {
    if (online) pending.push(() => pad(i, sign));
    enter();
    return;
  }
  if (stage !== 'live' || !audio) return;
  if (i === 0) {
    handX = (handX + 0.175) % 1;
    handY = 0.5 + 0.21 * Math.sin(handX * 8);
    x = handX;
    y = handY;
    hit({ type: 'hand', x, y, power: 0.73 });
  }
  if (i === 1) {
    side = sign || -side;
    lean = side * 0.88;
    hit({ type: 'body', x: 0.5 + side * 0.31, y: 0.52, power: 0.8 });
  }
  if (i === 2) {
    footX = 1 - footX;
    hit({ type: 'foot', x: footX, y: 0.76, power: 0.88 });
  }
}
pads.forEach((p, i) => (p.onclick = () => pad(i)));
window.addEventListener('keydown', (e) => {
  if ($('dialog[open]') || e.metaKey || e.ctrlKey || e.altKey || stage !== 'live') return;
  if (['ArrowLeft', 'KeyA', 'ArrowRight', 'KeyD'].includes(e.code)) {
    e.preventDefault();
    if (!e.repeat) {
      direction = ['ArrowLeft', 'KeyA'].includes(e.code) ? -1 : 1;
      pad(1, direction);
    }
  }
  if (e.code === 'Space') {
    e.preventDefault();
    if (!e.repeat) pad(2);
  }
});
window.addEventListener('keyup', (e) => {
  if (['ArrowLeft', 'KeyA', 'ArrowRight', 'KeyD'].includes(e.code)) direction = 0;
});
window.addEventListener('blur', () => (direction = 0));

const camera = $('#camera');
camera.onclick = () => {
  if (motion) {
    motion();
    return;
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    feedback('请用这台电脑的 Chrome 或 Safari 开启体感');
    return;
  }
  $('#permission').showModal();
};
$('#allow').onclick = async () => {
  const controller = (cameraRequest = new AbortController());
  $('#permission').close();
  camera.disabled = true;
  show($('#pose'));
  $('#pose').textContent = '正在开启体感';
  function onStatus(s) {
    $('#pose').textContent = s;
    if (s === '体感已关闭') {
      motion = null;
      camera.classList.remove('on');
      $('#camera span').textContent = '开启体感';
      setLabels(false);
      show($('#pose'), false);
      lean = 0;
      x = y = 0.5;
    }
  }
  try {
    const { openMotion } = await import('./motion.mjs');
    if (controller.signal.aborted) return onStatus('体感已关闭');
    const release = await openMotion({
      signal: controller.signal,
      onMove: (p) => {
        if (p.dancer !== 1) {
          x = p.x;
          y = p.y;
          lean = p.lean;
        }
        const a = camPaths[p.dancer || 0];
        a.push([p.x, p.y]);
        if (a.length > 12) a.shift();
      },
      onNote: (e) => hit(e, e.type === 'hand' ? camPaths[e.dancer || 0].splice(0) : []),
      onStatus,
    });
    if (controller.signal.aborted || away()) {
      release();
      onStatus('体感已关闭');
      return;
    }
    motion = () => {
      release();
      onStatus('体感已关闭');
    };
    camera.classList.add('on');
    $('#camera span').textContent = '关闭体感';
    setLabels(true);
  } catch (e) {
    onStatus('体感已关闭');
    if (e.name !== 'AbortError') feedback(e.message + '，可继续用触控或按键', 4000);
  } finally {
    camera.disabled = false;
  }
};
$('#mute').onclick = () => {
  muted = !muted;
  audio?.setVolume(muted ? 0 : 0.88);
  $('#vol').setAttribute('d', muted ? 'M16 9l6 6m0-6-6 6' : 'M16 8q3 4 0 8m3-11q5 7 0 14');
  $('#mute').setAttribute('aria-label', ($('#mute').title = muted ? '恢复声音' : '静音'));
};
show($('#full'), document.fullscreenEnabled);
$('#full').onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch {
    feedback('当前窗口不支持全屏');
  }
};
document.onfullscreenchange = () =>
  $('#full').setAttribute(
    'aria-label',
    ($('#full').title = document.fullscreenElement ? '退出全屏' : '全屏'),
  );
document.querySelectorAll('dialog').forEach((d) => {
  d.querySelector('.close').onclick = () => d.close();
  d.onclick = (e) => {
    if (e.target === d) {
      const r = d.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
        d.close();
    }
  };
});
$('#invite').onclick = () => {
  const linked = remoteActive() || remote || members.length > 1;
  show($('#disconnect'), linked);
  show($('#apart'), !linked);
  show($('#joinFriend'), !linked);
  $('#duet').textContent = linked
    ? '你们正在共享同一片海面。断开后可继续在本机演奏。'
    : '两个人可以共用这片海面，也可以各自打开声音之海，交换连接码合奏。';
  $('#invitation').showModal();
};
$('#apart').onclick = () => {
  $('#invitation').close();
  openRemoteHost(room);
};
$('#joinFriend').onclick = () => {
  $('#invitation').close();
  openRemoteGuest((channel) => {
    if (document.documentElement.hasAttribute('data-lab-away')) {
      channel.close();
      return;
    }
    pauseTake();
    connect(channel, true);
  });
};
function disconnect() {
  closeRemote();
  if (remote) connect(room.connect());
}
$('#disconnect').onclick = () => {
  $('#invitation').close();
  pauseTake();
  disconnect();
};
example.onclick = async () => {
  const ticket = turn;
  if (!(await prepare()) || stage !== 'idle' || ticket !== turn || away()) return;
  const path = [
    [0.24, 0.56],
    [0.28, 0.5],
    [0.29, 0.46],
    [0.32, 0.4],
    [0.35, 0.34],
    [0.39, 0.29],
    [0.44, 0.25],
    [0.49, 0.205],
    [0.53, 0.19],
    [0.58, 0.19],
    [0.62, 0.22],
    [0.67, 0.27],
    [0.71, 0.33],
    [0.755, 0.38],
    [0.79, 0.39],
    [0.82, 0.36],
    [0.84, 0.28],
  ];
  const events = [{ type: 'foot', x: 0.29, y: 0.74, power: 0.98, who: 0, t: 0.24 }];
  for (let j = 0; j <= 8; j++) {
    const [x, y] = path[2 * j];
    events.push({ type: 'hand', x, y, t: 0.38 + j * 0.094, who: 1, power: 0.54 });
  }
  const color = 0.16 + Math.random() * 0.68,
    form = 0.28 + 0.39 * Math.random();
  const launch = {
    path,
    foot: [0.29, 0.74],
    whoFoot: 0,
    whoHand: 1,
    hue: color,
    energy: 0.94,
    form,
    rule: { pace: 1.11, contour: [0.8, 0.56, 0.45, 0.34, 0.26] },
  };
  for (let i = 0; i < 5; i++) {
    const [x, y] = path[i * 4];
    events.push({
      type: 'hand',
      pair: true,
      who: i % 2,
      x,
      y: launch.rule.contour[i],
      t: 1.21 + 1.11 * [0, 0.235, 0.42, 0.71, 1][i],
      color,
      form,
      harmony: 0.54,
      power: 0.84,
      step: i,
      ...(i === 0 ? { launch } : {}),
    });
  }
  playBack(events, 5.05, 0, true);
};
let canvas = $('#sea'),
  world;
try {
  const { createWorld } = await import('./scene.mjs');
  world = createWorld(canvas);
} catch (e) {
  const copy = canvas.cloneNode(false);
  canvas.replaceWith(copy);
  canvas = copy;
  const { createSky } = await import('./sky.mjs');
  world = createSky(canvas);
  show($('#mode'));
}

let touches = new Map();
canvas.onpointerdown = (e) => {
  if (stage === 'replay') return;
  if (stage === 'idle') enter();
  canvas.setPointerCapture(e.pointerId);
  const sx = e.clientX,
    sy = e.clientY;
  const dancer = touches.size ? 1 : 0;
  touches.set(e.pointerId, {
    sx,
    sy,
    last: e.timeStamp,
    tx: sx,
    ty: sy,
    trail: [[sx / innerWidth, sy / innerHeight]],
    dancer,
  });
};
canvas.onpointermove = (e) => {
  if (stage === 'replay') return;
  const a = touches.get(e.pointerId);
  if (motion && !a) return;
  x = clamp(e.clientX / innerWidth);
  y = clamp(e.clientY / innerHeight);
  if (!a) return;
  if (!a.moved && Math.hypot(e.clientX - a.sx, e.clientY - a.sy) > 6) a.moved = true;
  const d = Math.hypot(e.clientX - a.tx, e.clientY - a.ty),
    dt = Math.max(10, e.timeStamp - a.last);
  if (a.moved && d > 4) {
    a.trail.push([x, y]);
    if (a.trail.length > 23) a.trail.splice(1, 1);
    if (
      hit({ type: 'hand', x, y, power: clamp((d / dt) * 0.65 + 0.27), dancer: a.dancer }, a.trail)
    ) {
      a.trail = [];
      a.sounded = true;
    }
    Object.assign(a, { tx: e.clientX, ty: e.clientY, last: e.timeStamp });
  }
};
canvas.onpointerup = (e) => {
  const a = touches.get(e.pointerId);
  touches.delete(e.pointerId);
  if (!a) return;
  const px = clamp(e.clientX / innerWidth),
    py = clamp(e.clientY / innerHeight);
  const apply = () => {
    if (stage !== 'live') return;
    if (!a.moved) hit({ type: 'foot', x: px, y: py, power: 0.84, dancer: a.dancer });
    else {
      if (!a.sounded) hit({ type: 'hand', x: px, y: py, power: 0.79, dancer: a.dancer }, a.trail);
      emit({ op: 'release', dancer: a.dancer, path: a.trail.concat([[px, py]]).slice(-24) });
    }
  };
  if (stage === 'live') apply();
  else if (loading || needJoin) pending.push(apply);
};
canvas.onpointercancel = (e) => touches.delete(e.pointerId);
const pending = [];
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
let previous = 0;
function draw(now) {
  requestAnimationFrame(draw);
  if (away() || now - previous < (reduce.matches ? 40 : 14)) return;
  const dt = Math.min(0.15, (now - previous) * 0.001);
  previous = now;
  if (!motion) {
    lean = direction || lean * Math.exp(-dt * 2.2);
    if (!touches.size) {
      x = 0.5 + (x - 0.5) * Math.exp(-dt * 0.88);
      y = 0.5 + (y - 0.5) * Math.exp(-dt * 0.88);
    }
  }
  walk *= Math.exp(-dt * 2);
  const playing = stage === 'live' || stage === 'replay';
  world.render({
    t: now / 1000,
    beat: playing ? t / 0.6 : now / 600,
    playing,
    x,
    y,
    lean,
    walk,
    events: traces.map((e) => ({ ...e, age: t - e.t })),
    people: Math.max(1, members.length),
    reduce: reduce.matches,
  });
}
function pauseTake() {
  turn++;
  if (needJoin) emit({ op: 'leave' });
  needJoin = false;
  pending.length = 0;
  touches.clear();
  cameraRequest?.abort();
  if (stage === 'live') finish();
  else if (stage === 'replay') back();
  else stop();
  ui();
}
function leave() {
  pauseTake();
  disconnect();
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}
window.addEventListener('ripple:leave', leave);
window.addEventListener('pagehide', leave);
document.addEventListener('visibilitychange', () => {
  // Keep the invitation alive while copying the two codes between apps.
  if (document.hidden) pauseTake();
});
connect(room.connect());
setInterval(() => {
  best = Infinity;
  sync();
}, 14000);
setInterval(tick, 18);
requestAnimationFrame(draw);
