// All positions are fractions of the playing surface. Store the original ratio
// so a saved gesture has the same collision times on another screen.
const Lab = (() => {
  const clamp = (n, min = 0, max = 1) => Math.min(max, Math.max(min, n));
  const modes = ['ripple', 'strings', 'orbit'];
  const voices = ['water', 'glass', 'wood', 'cloud'];
  const axes = ['x', 'y', 'radius', 'speed'];
  const scales = ['penta', 'minor', 'free'];
  const keys = { penta: [0, 2, 4, 7, 9], minor: [0, 2, 3, 5, 7, 8, 10] };
  const strings = [7, 11, 16];
  const defaults = (mode) => ({
    mode,
    voice: mode === 'ripple' ? 'water' : mode === 'strings' ? 'glass' : 'wood',
    pitch: mode === 'strings' ? 'x' : 'y',
    tone: mode === 'strings' ? 'y' : 'x',
    scale: 'penta',
    decay: mode === 'orbit' ? 0.82 : 1.65,
    space: 0.32,
    motion: 100,
    harmony: true,
    count: 11,
  });
  const speed = (s) => s.motion * 0.0048;
  function position(x, y, v = 0) {
    return { x, y: 1 - y, radius: clamp(2 * Math.hypot(x - 0.5, y - 0.5)), speed: clamp(v / 1.55) };
  }
  function frequency(value, scale) {
    const steps = keys[scale];
    let key = 24 * value;
    if (steps) {
      const i = Math.round(value * steps.length * 2);
      key = 12 * Math.floor(i / steps.length) + steps[i % steps.length];
    }
    return 440 * 2 ** ((key - 19) / 12);
  }
  function period(settings, x) {
    const fractions = [2, 1.5, 1, 0.75, 0.5];
    return (60 / settings.motion) * fractions[Math.min(4, Math.floor(x * 5))];
  }
  function meet(a, b, c, ratio) {
    const dx = b.x - a.x,
      dy = b.y - a.y;
    const d = Math.hypot(dx * Math.sqrt(ratio), dy / Math.sqrt(ratio));
    if (d < 0.028 || d <= c * (b.t - a.t) + 0.006) return null;
    const t = (d / c + a.t + b.t) / 2;
    if (t - a.t > 1.85) return null;
    const f = ((t - a.t) * c) / d;
    return { x: a.x + dx * f, y: a.y + dy * f, t, hz: Math.min(1550, 2 * Math.max(a.hz, b.hz)) };
  }
  // The live player, offline renderer and A/B preview all use this simulation.
  function engine(s, ratio, emit) {
    const hands = new Map(),
      waves = [],
      pending = [];
    let lastBell = -1,
      serial = 0,
      tick = -1,
      poly = 0;
    function sound(p, t, kind, gain, hz, velocity = 0) {
      const params = position(p.x, p.y, velocity);
      const hit = {
        x: p.x,
        y: p.y,
        t,
        kind,
        gain,
        hz: hz ?? frequency(params[s.pitch], s.scale),
        pan: 1.4 * (p.x - 0.5),
        brightness: params[s.tone],
      };
      if (t - tick >= 0.045) {
        tick = t;
        poly = 0;
      }
      if (++poly <= 6) emit(hit);
      return hit;
    }
    function strike(p, t, kind, velocity) {
      const v =
        kind === 'touch' ? 0.87 : kind === 'pulse' ? 0.64 : 0.44 + 0.32 * clamp(velocity / 1.55);
      const hit = sound(p, t, kind, v, null, velocity);
      if (s.mode !== 'ripple') return;
      const wave = { ...hit, owner: p.serial };
      if (s.harmony) {
        for (const other of waves) {
          if (other.owner === wave.owner || t - other.t > 1.8) continue;
          const cross = meet(other, wave, speed(s), ratio);
          if (cross) pending.push(cross);
        }
        pending.sort((a, b) => a.t - b.t);
      }
      waves.push(wave);
      if (waves.length > 14) waves.shift();
    }
    function advance(now) {
      if (s.mode === 'orbit') {
        for (;;) {
          let p;
          for (const h of hands.values()) if (!p || h.next < p.next) p = h;
          if (!p || p.next > now) break;
          strike(p, p.next, 'pulse', p.v);
          p.next += period(s, p.x);
        }
      }
      while (pending.length && pending[0].t <= now) {
        const h = pending.shift();
        if (h.t - lastBell >= 0.185) {
          sound(h, h.t, 'bell', 0.48, h.hz);
          lastBell = h.t;
        }
      }
    }
    function point([ms, id, X, Y, op]) {
      const t = ms / 1000,
        x = X / 1000,
        y = Y / 1000;
      advance(t);
      if (op === 2) {
        hands.delete(id);
        return;
      }
      let h = hands.get(id);
      const lane = Math.min(s.count - 1, Math.floor(x * s.count));
      const cx = (lane + 0.5) / s.count;
      if (!h || op === 0) {
        h = {
          x,
          y,
          v: 0,
          serial: ++serial,
          t,
          last: t,
          lane,
          lx: x,
          ly: y,
          next: t + period(s, x),
        };
        hands.set(id, h);
        strike(s.mode === 'strings' ? { ...h, x: cx } : h, t, 'touch', 0);
        return;
      }
      const v = Math.hypot(h.x - x, h.y - y) / Math.max(0.012, t - h.t);
      h.v = v * 0.7 + h.v * 0.3;
      if (s.mode === 'strings' && h.lane !== lane) {
        const step = Math.sign(lane - h.lane);
        for (let i = h.lane + step; i !== lane + step; i += step) {
          strike({ ...h, x: (i + 0.5) / s.count, y }, t, 'drag', h.v);
        }
      } else if (
        s.mode === 'ripple' &&
        t - h.last >= 0.087 &&
        Math.hypot(x - h.lx, y - h.ly) > 0.059
      ) {
        strike({ ...h, x, y }, t, 'drag', h.v);
        h.last = t;
        h.lx = x;
        h.ly = y;
      }
      Object.assign(h, { x, y, t, lane });
    }
    return { point, advance };
  }
  function score(clip, s) {
    const notes = [];
    const run = engine(s, clip.ratio, (n) => notes.push(n));
    for (const point of clip.points) run.point(point);
    run.advance(clip.ms / 1000 + (s.mode === 'ripple' ? 1.86 : 0));
    return notes;
  }
  function demo() {
    const points = [];
    function arc(id, t, len, x, y, X, Y, curve = 0) {
      const steps = Math.ceil(len / 28);
      for (let k = 0; k < steps; k++) {
        const a = k / steps;
        points.push([
          t + Math.round(len * a),
          id,
          Math.round(x + (X - x) * a),
          Math.round(y + (Y - y) * a + curve * Math.sin(a * Math.PI)),
          k === 0 ? 0 : 1,
        ]);
      }
      points.push([t + len, id, X, Y, 2]);
    }
    arc(1, 0, 920, 255, 812, 255, 812);
    arc(2, 350, 925, 548, 488, 548, 488);
    arc(1, 1580, 1130, 380, 688, 720, 410, -141);
    arc(2, 2790, 800, 388, 525, 388, 525);
    arc(1, 3070, 730, 686, 311, 686, 311);
    arc(1, 4130, 1970, 235, 802, 235, 802);
    arc(2, 4460, 1750, 438, 511, 438, 511);
    arc(3, 4860, 760, 759, 335, 633, 164, -50);
    arc(2, 6560, 570, 652, 300, 652, 300);
    arc(1, 6630, 990, 341, 589, 341, 589);
    return { ratio: 1.52, ms: 8500, points: points.sort((a, b) => a[0] - b[0]) };
  }
  // Import only the documented bounded fields. No executable patch data.
  function project(raw) {
    const ensure = (ok) => {
      if (!ok) throw Error('Invalid Ripple Lab project');
    };
    ensure(
      raw.version === 1 &&
        typeof raw.name === 'string' &&
        raw.name.trim().length &&
        raw.name.length <= 64,
    );
    const patches = raw.patches;
    ensure(Array.isArray(patches) && patches.length === 2);
    const settings = patches.map((s) => {
      for (const [key, list] of Object.entries({
        mode: modes,
        voice: voices,
        tone: axes,
        pitch: axes,
        scale: scales,
        count: strings,
      }))
        ensure(list.includes(s[key]));
      for (const [key, min, max] of [
        ['space', 0, 1],
        ['decay', 0.3, 3.5],
        ['motion', 50, 175],
      ])
        ensure(Number.isFinite(s[key]) && s[key] >= min && s[key] <= max);
      ensure(typeof s.harmony === 'boolean');
      return Object.fromEntries(Object.keys(defaults(s.mode)).map((k) => [k, s[k]]));
    });
    const { points, ms, ratio } = raw.clip;
    ensure(
      Number.isFinite(ratio) &&
        ratio >= 0.2 &&
        ratio <= 6 &&
        Number.isInteger(ms) &&
        ms >= 400 &&
        ms <= 30000,
    );
    ensure(Array.isArray(points) && points.length > 1 && points.length <= 12000);
    const down = new Set();
    let last = 0;
    for (const p of points) {
      ensure(Array.isArray(p) && p.length === 5 && p.every(Number.isInteger));
      const [t, id, x, y, op] = p;
      ensure(
        t >= last &&
          t <= ms &&
          x >= 0 &&
          x <= 1000 &&
          y >= 0 &&
          y <= 1000 &&
          id >= 0 &&
          id < 10 &&
          op >= 0 &&
          op <= 2,
      );
      ensure(op === 0 ? !down.has(id) : down.has(id));
      if (op === 0) down.add(id);
      if (op === 2) down.delete(id);
      ensure(down.size <= 5);
      last = t;
    }
    ensure(!down.size);
    return {
      name: raw.name.trim(),
      version: 1,
      patches: settings,
      active: raw.active === 1 ? 1 : 0,
      clip: { ratio, ms, points },
      example: raw.example === true,
    };
  }
  // A fragment describes a playable instrument, never a name or a recording.
  const fields = [
    'mode',
    'voice',
    'pitch',
    'tone',
    'scale',
    'decay',
    'space',
    'motion',
    'harmony',
    'count',
  ];
  function encode(s) {
    return '#patch1=' + fields.map((k) => s[k]).join(',');
  }
  function decode(hash) {
    if (!hash.startsWith('#patch1=') || hash.length > 220) throw Error('Invalid instrument');
    const values = hash.slice(8).split(',');
    if (values.length !== fields.length || !['true', 'false'].includes(values[8]))
      throw Error('Invalid instrument');
    const patch = Object.fromEntries(
      fields.map((k, i) => [
        k,
        i < 5 ? values[i] : i === 8 ? values[i] === 'true' : Number(values[i]),
      ]),
    );
    return project({ version: 1, name: 'Shared', patches: [patch, patch], clip: demo() })
      .patches[0];
  }
  return {
    engine,
    score,
    meet,
    defaults,
    frequency,
    period,
    clamp,
    modes,
    voices,
    project,
    demo,
    speed,
    encode,
    decode,
  };
})();
if (typeof module !== 'undefined') module.exports = Lab;
