const by = (id) => document.getElementById(id),
  bound = (x, low = 0, high = 1) => Math.min(high, Math.max(low, x));
const colors = ['#73f2df', '#82cfff', '#c5a6ff', '#ffc381'],
  DUR = 58.8,
  BAR = 2.4,
  LINE = BAR * 2;

const seed = JSON.parse(by('seed').textContent);
const read = (k) => {
  try {
    return JSON.parse(localStorage.getItem(k));
  } catch {
    return null;
  }
};
// Each transfer opens its own copy. Refreshing the tab keeps the same draft,
// but a new transfer never inherits words or a previous arrangement.
const incomingLink = location.hash.startsWith('#play=');
const studioKey = incomingLink
  ? 'take-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7)
  : history.state?.rippleTake;
const storeKey = 'ripple.next.2.' + (seed?.key || studioKey || 'local'),
  memKey = 'ripple.next.model.1';
const saved = read(storeKey) || seed || {};
const dice = () => Math.floor(Math.random() * 2147483647);
let take = saved.take || [],
  words = saved.words || Array(12).fill(''),
  variant = saved.variant || 'change',
  undoList = [],
  priorWords = null;
let tone = saved.tone ?? 0,
  spark = saved.spark ?? 0.53,
  curiosity = saved.curiosity ?? 0.38,
  initiative = saved.initiative ?? true;
let track = saved.track || { seed: dice(), density: 0.48, tone },
  arranged = !!saved.arranged;
let learning = read(memKey + '.enabled') !== false,
  model = read(memKey) || Partner.fresh(),
  recent = [],
  liked = false;
const mind = () => (learning ? model : Partner.fresh());
function project() {
  return { take, words, variant, tone, spark, curiosity, initiative, track, arranged };
}
function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    by('local').textContent = '仅本次有效，请导出保存';
  }
}
function preserve() {
  write(storeKey, project());
}
function remember() {
  if (learning) write(memKey, model);
}
const pathMap = {
  sliders: 'M3 7h4m4 0h10M3 17h10m4 0h4M7 5h4v4H7zM13 15h4v4h-4z',
  star: 'M10 3Q11 11 18 12Q11 13 10 21Q9 13 2 12Q9 11 10 3ZM19 2v6m-3-3h6',
  heart: 'M12 21L4 13C-3 5 7 0 12 7C17 0 27 5 20 13Z',
  play: 'M7 4L21 12 7 20Z',
  pause: 'M6 4H10V20H6ZM14 4H18V20H14Z',
  save: 'M4 15V19Q4 21 6 21H18Q20 21 20 19V15M12 3V15M7 10L12 15 17 10',
  jam: 'M2 10V15M7 5V19M12 2V22M17 7V17M22 10V14',
  mic: 'M8 6a4 4 0 018 0v6a4 4 0 01-8 0ZM5 10v2a7 7 0 0014 0v-2M12 19V22M9 22H15',
  game: 'M8 6h8q4 0 5 6l1 5q.15 4-4 1l-3-3H9l-3 3q-4 3-4-1l1-5q1-6 5-6ZM6 11H10M8 9V13M15 11h.15M18 10h.16',
  down: 'M6 9L12 15 18 9',
  repeat: 'M4 11V8Q4 5 7 5H20L17 2M20 5L17 8M20 13V16Q20 19 17 19H4L7 22M4 19L7 16',
  undo: 'M8 4L3 9 8 14M3 9H14Q20 9 20 14Q20 20 14 20H10',
  clear: 'M3 6H21M9 6V3H15V6M5 6L6 21H18L19 6M10 10V17M14 10V17',
  close: 'M6 6L18 18M6 18L18 6',
  rewind: 'M5 5V19M19 5L8 12 19 19Z',
  sound: 'M3 9H7L12 5V19L7 15H3ZM16 8Q20 12 16 16M19 5Q26 12 19 19',
  muted: 'M3 9H7L12 5V19L7 15H3ZM16 9L22 15M16 15L22 9',
  pulse: 'M2 12H6L10 4 14 20 18 12H22',
  lock: 'M7 10V7a5 5 0 0110 0V10M5 10H19V21H5ZM12 14V17',
};
function ico(id, size = 17) {
  return (
    '<svg aria-hidden="true" width="' +
    size +
    '" height="' +
    size +
    '" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" fill="' +
    (['pause', 'play'].includes(id) ? 'currentColor' : 'none') +
    '"><path d="' +
    pathMap[id] +
    '"/></svg>'
  );
}
document.querySelectorAll('[data-icon]').forEach((el) => (el.innerHTML = ico(el.dataset.icon)));
let notifyID;
function tell(s) {
  by('toast').textContent = s;
  by('toast').classList.add('show');
  clearTimeout(notifyID);
  notifyID = setTimeout(() => by('toast').classList.remove('show'), 2350);
}
const timeLabel = (t) => '0:' + String(Math.floor(bound(t, 0, 59))).padStart(2, '0');
const lineAt = (t) => bound(Math.floor((t + 0.0001) / LINE), 0, 11);
const ocean = by('ocean').getContext('2d'),
  rail = by('wave').getContext('2d');
let ctx = null,
  song = null,
  loading = null,
  master = null,
  part = null,
  amp = null;
let mode = 'jam',
  playing = false,
  offset = 0,
  startAt = 0,
  loopLine = -1,
  game = null,
  gameStarted = false,
  finished = false,
  requestID = 0;
let events = [],
  cursor = 0,
  activePulses = [],
  lastBeat = -1,
  feedback = '',
  feedEnd = 0;
const clock = () => (playing ? ctx.currentTime - startAt : offset);
const now = () => performance.now() / 1000;
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const keyNames = ['a', 's', 'k', 'l'];

let scheduleID,
  scheduled = new Set(),
  nextOffer = Infinity,
  live = false,
  voice = null,
  starting = false;
const names = ['水滴', '玻璃', '木质', '云雾'];
function makeMix(c) {
  const node = c.createGain(),
    comp = c.createDynamicsCompressor();
  comp.threshold.value = -10;
  comp.knee.value = 10;
  comp.attack.value = 0.003;
  comp.release.value = 0.15;
  comp.ratio.value = 5;
  node.connect(comp);
  comp.connect(c.destination);
  return node;
}
function wake() {
  if (!ctx) {
    ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
    master = makeMix(ctx);
    master.gain.value = +by('vol').value / 100;
  }
  if (ctx.state !== 'running') ctx.resume().catch(() => {});

  return prepareTrack();
}
let rendering = null;
function prepareTrack() {
  const spec = track;
  if (rendering !== spec || !loading) {
    rendering = spec;
    loading = Groove.render(spec.seed, spec.density, spec.tone)
      .then((buffer) => {
        if (rendering !== spec) return buffer;
        song = buffer;
        const ch = buffer.getChannelData(0);
        for (let i = 0; i < levels.length; i++) {
          let lo = Math.floor((i * ch.length) / levels.length),
            hi = Math.floor(((i + 1) * ch.length) / levels.length),
            sum = 0;
          for (let j = lo; j < hi; j += 8) sum += ch[j] * ch[j];
          levels[i] = bound(Math.sqrt((sum * 8) / (hi - lo)) * 4.15, 0.12, 1);
        }
        return buffer;
      })
      .catch((e) => {
        if (rendering === spec) loading = null;
        throw e;
      });
  }
  return loading;
}
const note = Timbre.play;
function score(notes) {
  return notes.slice().sort((a, b) => a.t - b.t);
}
function schedule() {
  if (!playing || !amp) return;
  const t = clock();
  for (let i = cursor; i < events.length && events[i].t < t + 0.16; i++) {
    const n = events[i];
    if (scheduled.has(n) || n.t < t - 0.12) continue;
    scheduled.add(n);
    note(ctx, amp, n, Math.max(ctx.currentTime, startAt + n.t));
  }
  // Only improvise during a live jam. Playback, export and dancing stay repeatable.
  if (
    mode === 'jam' &&
    live &&
    !arranged &&
    variant === 'change' &&
    initiative &&
    t > nextOffer &&
    t < 54
  ) {
    const at = Math.ceil((t + 0.25) / BAR) * BAR;
    nextOffer = at + BAR * 3;
    if (!events.some((e) => e.t > at - BAR && e.t < at + BAR) && take.length < 1190) {
      const p = Partner.phrase(
        mind(),
        at,
        dice(),
        Partner.choose(mind(), Math.random, tone),
        Math.random(),
        curiosity,
        recent,
      );
      saveUndo(p, 'add');
      append(p);
      preserve();
      updateNotes();
    }
  }
}
function append(list) {
  take.push(...list);
  if (!playing) return;
  const tail = events.splice(cursor);
  events.push(...score(tail.concat(list)));
}
function flash(lane, who) {
  const t = now();
  activePulses.push({ lane, who, t });
  if (who === 'reply' || who === 'user') {
    feedback = who === 'reply' ? '它的乐句' : '你的乐句';
    feedEnd = t + 0.57;
  }
}
function addTouch(lane, t, power = 0.9, second = false) {
  if (t > DUR - 0.1 || !amp) return;
  if (take.length > 1196) {
    tell('这段演奏已满，可以先导出作品');
    return;
  }
  const entry = {
    lane,
    t: Math.round(Math.max(0, t) * 1000) / 1000,
    power,
    tone: second ? (tone + 2) % 4 : tone,
    spark,
    second,
  };
  // When the two players overlap, give the later strike a shared overtone.
  const other = recent.at(-1);
  if (other && other.second !== second && Math.abs(other.t - t) < 0.17)
    entry.morph = (other.lane + lane + 1) / 7;
  if (recent.length && (t < recent.at(-1).t || t - recent.at(-1).t > BAR)) recent = [];
  if (learning) {
    Partner.learn(model, recent, entry);
    remember();
  }
  const answers = Partner.answer(mind(), recent, entry, variant, curiosity, dice());
  recent = [...recent.slice(-1), entry];
  live = true;
  nextOffer = t + BAR * 2;
  const list = [entry, ...answers];
  saveUndo(list, 'add');
  append(list);
  schedule();
  updateNotes();
  preserve();
}
function dropPart() {
  clearInterval(scheduleID);
  if (!part) return;
  const old = amp;
  old.gain.setTargetAtTime(0, ctx.currentTime, 0.008);
  try {
    part.stop(ctx.currentTime + 0.04);
  } catch {}
  setTimeout(() => old.disconnect(), 80);
  part = null;
  amp = null;
}

function softPause() {
  ++requestID;
  starting = false;
  if (playing) offset = bound(clock(), mode === 'game' ? -BAR : 0, DUR);
  playing = false;
  live = false;
  recent = [];
  dropPart();
  finishVoice();
  Sensors.stop();
  uiState();
}
function playBuffer(c, target, buffer, at, position) {
  if (!buffer || position >= buffer.duration) return;
  const source = c.createBufferSource();
  source.buffer = buffer;
  source.connect(target);
  source.start(at + Math.max(0, position), Math.max(0, position));
  return source;
}
function runFrom(t) {
  dropPart();
  offset = t;
  startAt = ctx.currentTime - t + 0.025;
  playing = true;
  amp = ctx.createGain();
  amp.connect(master);
  part = playBuffer(ctx, amp, song, startAt, t);
  if (Vocal.active()) {
    Vocal.begin(startAt);
    for (let i = 1; i <= 4; i++)
      note(
        ctx,
        amp,
        { lane: i === 4 ? 3 : 0, tone: 2, power: 0.72, spark: 0.4 },
        startAt - i * 0.6,
        0.68,
      );
  } else playBuffer(ctx, amp, voice, startAt, t);
  events = score(take).filter((e) => e.t >= t - 0.001);
  cursor = 0;
  scheduled.clear();
  lastBeat = -1;
  schedule();
  scheduleID = setInterval(schedule, 30);
  uiState();
}
async function start(t = offset, firstKey = null) {
  const token = ++requestID;
  starting = true;
  try {
    await wake();
    // Some audio devices report 'running' several hundred ms before their clock advances.
    // Keep the timing of all fingers that landed in this interval.
    const limit = now() + 1;
    while (ctx.currentTime < 0.007 && now() < limit && token === requestID)
      await new Promise((resolve) => setTimeout(resolve, 8));
    if (token !== requestID) return;
    if (document.hidden) {
      softPause();
      return;
    }
    if (t >= DUR - 0.02) t = 0;
    runFrom(t);
    if (firstKey !== null) addTouch(firstKey.lane, t, firstKey.power, firstKey.second);
  } catch (err) {
    if (token !== requestID) return;
    softPause();
    tell('声音未能启动，请再点一次播放');
    console.warn(err);
  } finally {
    if (token === requestID) starting = false;
  }
}
function restart() {
  if (Vocal.active()) softPause();
  if (mode === 'game') {
    beginGame();
    return;
  }
  if (loopLine >= 0) {
    start(loopLine * LINE);
    return;
  }
  start(0);
}
function play() {
  if (playing || Vocal.active() || starting) {
    softPause();
    return;
  }
  if (mode === 'game' && (!gameStarted || finished)) {
    beginGame();
    return;
  }
  start();
}
function beginGame() {
  softPause();
  gameStarted = true;
  finished = false;
  game = makeRhythm(take);
  feedback = '';
  feedEnd = 0;
  activePulses = [];
  offset = -BAR;
  start(-BAR);
}
function seek(t) {
  if (mode === 'game' || Vocal.active()) return;
  if (loopLine >= 0) loopLine = lineAt(t);
  if (playing) runFrom(t);
  else {
    if (starting) softPause();
    offset = t;
  }
  updateWords(true);
}

function setMode(next) {
  if (next === mode) return;
  if (Vocal.active()) softPause();
  if (next === 'game' || mode === 'game') {
    softPause();
    offset = 0;
    gameStarted = finished = false;
    activePulses = [];
  }
  if (next === 'sing') Sensors.stop();
  live = false;
  loopLine = -1;
  mode = next;
  game = next === 'game' ? makeRhythm(take) : null;
  feedback = '';
  feedEnd = 0;
  if (mode === 'dance' && !playing && !starting) start(0);
  uiState();
  updateWords(true);
}
function saveUndo(list, kind) {
  undoList.push({ list, kind, arranged, track, tone, spark });
  if (undoList.length > 96) undoList.shift();
}
function revise(clear) {
  if (mode === 'game') return;
  const was = playing;
  softPause();
  live = false;
  recent = [];
  liked = false;
  if (clear) {
    if (!take.length) return;
    saveUndo(take, 'remove');
    take = [];
    arranged = false;
    offset = 0;
    tell('已清空演奏，歌词和人声保留。可撤销');
  } else {
    const last = undoList.pop();
    if (!last) return;
    if (last.kind === 'remove') {
      take = last.list;
      arranged = last.arranged;
      track = last.track;
      tone = last.tone;
      spark = last.spark;
      offset = 0;
    } else take = take.filter((n) => !last.list.includes(n));
  }
  preserve();
  uiState();
  if (was && !clear) start();
}
by('undo').onclick = () => revise(false);
by('clear').onclick = () => revise(true);
by('answer').value = variant;
by('answer').onchange = () => {
  variant = by('answer').value;
  preserve();
  uiState();
  tell('已应用到接下来的演奏');
};
by('play').onclick = play;
by('rewind').onclick = restart;
by('seek').oninput = (e) => seek(+e.target.value);
for (const id of ['jam', 'dance', 'game', 'sing']) by(id).onclick = () => setMode(id);
let remembered = 76;
function volume() {
  const v = +by('vol').value;
  if (v) remembered = v;
  if (master) master.gain.setTargetAtTime(v / 100, ctx.currentTime, 0.016);
  by('mute').innerHTML = ico(v ? 'sound' : 'muted', 19);
  by('mute').title = v ? '静音' : '开启声音';
  by('mute').setAttribute('aria-label', by('mute').title);
}
by('vol').oninput = volume;
by('mute').onclick = () => {
  by('vol').value = +by('vol').value ? 0 : remembered;
  volume();
};
volume();
const levels = Array.from(
  { length: 220 },
  (_, i) =>
    0.17 +
    0.63 *
      (0.51 + 0.24 * Math.sin(i * 0.44) + 0.19 * Math.sin(i * 0.173) + 0.14 * Math.cos(i * 1.83)),
);
