const clamp = (n, a = 0, b = 1) => Math.max(a, Math.min(b, n));
const fract = (x) => x - Math.floor(x);
const mix = (a, b, t) => a + (b - a) * t;
const point = (a) => [a.x, a.y];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const keep = ([x, y]) => [clamp(x, 0.025, 0.975), clamp(y, 0.04, 0.91)];
const actor = (a) => a.actor ?? 'p' + a.who;
function resample(path, n) {
  const lengths = [0];
  for (let i = 1; i < path.length; i++) lengths.push(lengths.at(-1) + dist(path[i - 1], path[i]));
  const len = lengths.at(-1);
  if (len < 0.002) return Array.from({ length: n }, () => path[0]);
  let j = 1;
  return Array.from({ length: n }, (_, i) => {
    const l = (i * len) / (n - 1);
    while (j < path.length - 1 && lengths[j] < l) j++;
    return path[j].map((val, k) =>
      mix(path[j - 1][k], val, (l - lengths[j - 1]) / Math.max(1e-9, lengths[j] - lengths[j - 1])),
    );
  });
}
function gestures(a, b) {
  const hand = a.type === 'hand' ? a : b.type === 'hand' ? b : a.type === 'body' ? a : b;
  const foot = hand === a ? b : a;
  const floor = [foot.x, clamp(foot.y, 0.65, 0.8)];
  let path = hand.path || [point(hand)];
  if (path.length < 2 || path.every((p) => dist(p, path[0]) < 0.021)) {
    const dx = hand.x > 0.5 ? -0.29 : 0.29;
    path = Array.from({ length: 12 }, (_, i) => {
      const f = i / 11;
      return keep([
        hand.x + dx * f,
        hand.y - (0.1 + hand.power * 0.24) * Math.sin(f * Math.PI) - 0.09 * f,
      ]);
    });
  }
  return { foot, hand, floor, path: resample(path.map(keep), 17) };
}
function pairSound(a, b, t, preset, id, seed) {
  const { foot, hand, floor, path } = gestures(a, b);
  const slope = path.at(-1)[0] - path[0][0];
  const curvature = path[8][1] - (path[0][1] + path.at(-1)[1]) * 0.5;
  const energy = clamp(foot.power * 0.61 + hand.power * 0.39);
  const span = path.slice(1).reduce((s, p, i) => s + dist(p, path[i]), 0);
  const pitch = clamp((path[0][1] - path.at(-1)[1]) * 0.75 + slope * 0.4 + curvature, -0.45, 0.45);
  const players = [actor(a), actor(b)].sort();
  const kind = [a.type, b.type].sort().join('+');
  const fresh = {
    color: fract(seed + Math.abs(curvature) * 0.93 + energy * 0.31 + span * 0.31),
    form: clamp(0.44 + curvature * 0.84 + pitch * 0.58 + (seed - 0.5) * 0.61),
    pace: clamp(
      1.17 - 0.35 * foot.power + Math.min(0.3, Math.abs(a.t - b.t) * 0.17) + 0.14 * (seed - 0.5),
      0.74,
      1.4,
    ),
    harmony: clamp(pitch * 1.5 + 0.48 * (hand.power - foot.power) + 0.58 * (seed - 0.5), -1, 1),
    contour: [0, 4, 8, 12, 16].map((i, k) =>
      clamp(
        0.14 +
          path[i][1] * 0.61 +
          0.26 * Math.cos(k * (1 + span) + seed * 5) +
          Math.sin(i * 0.74) * 0.091,
        0.02,
        0.98,
      ),
    ),
  };
  const rule = preset || fresh;
  const hue = fract(rule.color + 0.048 * (energy - 0.5));
  const form = clamp(rule.form * 0.8 + energy * 0.2);
  const launch = {
    path,
    foot: floor,
    whoFoot: foot.who,
    whoHand: hand.who,
    hue,
    energy,
    form,
    rule,
    id,
    kind,
    solo: players[0] === players[1],
    players: [...new Set([foot.owner, hand.owner])],
    recall: !!preset,
    example: !!hand.example,
  };
  return rule.contour.map((tone, k) => {
    const p = path[k * 4];
    return {
      t: t + rule.pace * [0, 0.235, 0.42, 0.71, 1][k],
      who: k % 2 ? hand.who : foot.who,
      type: 'hand',
      pair: true,
      x: k ? p[0] : floor[0],
      y: clamp(0.69 * tone + 0.31 * p[1] + 0.07 * (0.5 - energy)),
      power: clamp(0.22 + 0.6 * energy + Math.sin(k * 2.4) * 0.11),
      color: hue,
      form,
      harmony: rule.harmony,
      step: k,
      ...(!k ? { launch } : {}),
    };
  });
}
function validateRule(r) {
  if (
    !r ||
    ![r.color, r.form, r.harmony, r.pace].every(Number.isFinite) ||
    !Array.isArray(r.contour) ||
    r.contour.length !== 5 ||
    !r.contour.every(Number.isFinite)
  )
    return null;
  return {
    color: clamp(r.color),
    form: clamp(r.form),
    harmony: clamp(r.harmony, -1, 1),
    pace: clamp(r.pace, 0.74, 1.4),
    contour: r.contour.map((i) => clamp(i)),
  };
}
class Encounters {
  constructor(emit) {
    this.emit = emit;
    this.strokes = new Map();
    this.recent = [];
    this.last = new Map();
    this.rules = new Map();
    this.serial = 0;
    this.seed = Math.random();
  }
  remember(owner, other, rule, kind) {
    const key = [owner, other].sort((a, b) => a - b).join('_');
    if (rule) {
      const book = this.rules.get(key) || new Map();
      book.set(kind, rule);
      this.rules.set(key, book);
    } else this.rules.delete(key);
    return key;
  }
  forget(owner) {
    this.pause(owner);
    for (const key of this.rules.keys())
      if (key.split('_').includes(String(owner))) this.rules.delete(key);
  }
  pause(owner) {
    // A fresh take starts at zero. Release the previous cooldown but keep recalled phrases.
    for (const key of this.last.keys())
      if (key.split('_').includes(String(owner))) this.last.delete(key);
    this.recent = this.recent.filter((e) => e.owner !== owner);
    for (const [a, s] of this.strokes)
      if (s.end.owner === owner) {
        clearTimeout(s.timer);
        this.strokes.delete(a);
      }
  }
  accept(e, trail) {
    if (e.type !== 'hand') return this.offer(e, e.t);
    const key = actor(e);
    const old = this.strokes.get(key);
    if (old) clearTimeout(old.timer);
    const joined = old && e.t - old.end.t < 0.57;
    const s = { start: joined ? old.start : e.t, end: e, points: joined ? old.points : [] };
    s.points.push(...trail, point(e));
    if (s.points.length > 96) s.points = resample(s.points, 48);
    this.strokes.set(key, s);
    if (e.t - s.start > 1.05) return this.release(key, e.t);
    s.timer = setTimeout(() => this.release(key, e.t + 0.205), 205);
  }
  release(key, t, extra = []) {
    const s = this.strokes.get(key);
    if (!s) return;
    this.strokes.delete(key);
    clearTimeout(s.timer);
    this.offer({ ...s.end, t, path: s.points.concat(extra), from: s.start }, t);
  }
  offer(e, t) {
    this.recent = this.recent.filter((o) => actor(o) !== actor(e) || o.type !== e.type);
    const affinity = (o) =>
      Number(actor(o) !== actor(e)) * 3 +
      Number(e.type !== o.type) * 2 +
      Number([e.type, o.type].includes('hand')) -
      Math.abs(t - o.t) * 0.52;
    const pick = this.recent
      .filter(
        (o) =>
          (actor(o) !== actor(e) || o.type !== e.type) &&
          (!e.example || o.example) &&
          (!o.example || e.example),
      )
      .sort((a, b) => affinity(b) - affinity(a))[0];
    if (pick) {
      const pair = [e.owner, pick.owner].sort((a, b) => a - b).join('_');
      if (t - (this.last.get(pair) ?? -9) > 0.73) {
        this.last.set(pair, t);
        this.recent.splice(this.recent.indexOf(pick), 1);
        const id = ++this.serial;
        const seed = fract(this.seed + id * 0.6180339 + e.power * 0.11 + pick.power * 0.21);
        const kind = [e.type, pick.type].sort().join('+');
        this.emit(pairSound(e, pick, t + 0.025, this.rules.get(pair)?.get(kind), id, seed));
        return;
      }
    }
    this.recent.unshift(e);
  }
}
export { Encounters, validateRule };
