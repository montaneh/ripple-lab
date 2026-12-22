// The pad and the player excite the same resonator. All phases are in cycles.
globalThis.RippleInstrument = (() => {
  'use strict';
  const scale = [50, 53, 55, 57, 60, 62, 65, 67, 69, 72, 74];
  const tune = (n) => 440 * 2 ** ((n - 69) / 12);
  const clamp = (x) => Math.min(1, Math.max(0, x));
  const table = Float32Array.from({ length: 32768 }, (_, i) => Math.sin((i * Math.PI) / 16384));
  const sin = (phase) => table[(phase * 32768) & 32767];

  // Separate random streams for composition and excitation. Changing sample
  // rate or shortening the audition must leave the musical decisions intact.
  function random(seed) {
    let state = (seed ^ 0x397892ef) >>> 0;
    return () => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 4294967296;
    };
  }

  function instrument(p, sr, seconds) {
    const { seed, flux, space, light, grain, drift, motion } = p;
    const length = Math.round(seconds * sr);
    const left = new Float32Array(length),
      right = new Float32Array(length);
    const send = new Float32Array(length);
    const decay = (time) => Math.exp(-1 / (time * sr));
    const index = (t) => Math.round(t * sr);
    const bow = clamp(space * 1.42 - motion * 1.04);

    // Short calls fan out from a touch at the top of the instrument.
    // Their pitch sweeps follow successive slopes of the observation.
    function spray(start, f, level, height, step) {
      const grains = Math.floor(1 + 5 * height * motion);
      for (let j = 0; j < grains; j++) {
        const a = flux[(step + j) & 15],
          b = flux[(step + j + 1) & 15];
        const offset = start + index(0.104 + j * (0.047 + 0.064 * a));
        const count = index(0.24 - 0.018 * j + 0.075 * b);
        const available = Math.min(length - offset, count);
        const pitch = (f * [2, 3, 2, 4, 3, 4][j]) / sr;
        const bend = (b - a + 0.28) * (0.067 + 0.175 * drift);
        const gain = level * height ** 2 * (0.19 + 0.21 * light) * (1 - 0.117 * j);
        const l = gain * (j % 2 ? 1 : 0.43),
          h = gain * (j % 2 ? 0.4 : 1);
        let phase = 0;
        for (let i = 0; i < available; i++) {
          const q = i / count;
          phase += pitch * (1 - bend * (1 - q) ** 2);
          const window = sin(q * 0.5);
          const x = sin(phase + 0.076 * sin(phase * 2.03)) * window * window;
          left[offset + i] += l * x;
          right[offset + i] += h * x;
          send[offset + i] += gain * x;
        }
      }
    }

    // A short burst excites a fractional-delay string. A second, freely
    // tuned shell rings against it and opens into a pair of beating tones.
    function pluck(t, key, height, force, level, pan, step) {
      const start = index(t),
        f = tune(scale[key]),
        dt = f / sr;
      const r = random(seed ^ (step * 15391 + key * 7507));
      const pulse = flux[step & 15];
      const hard = 0.48 * height + 0.27 * light + 0.16 * force + 0.09 * pulse;
      const ring = 2.69 + 1.28 * height + 0.078 * grain;
      const duration = 0.92 + 0.59 * space + 0.26 * height + 0.11 * pulse;
      const count = index(duration),
        available = Math.min(length - start, count);
      const attack = 1 / index(0.0014 + 0.004 * (1 - hard) + 0.019 * bow * height);
      const release = 1 / index(0.16);
      const gain = (0.36 + 0.64 * force) * level * (1.14 - key * 0.024);
      const l = gain * Math.sqrt(1 - pan),
        h = gain * Math.sqrt(1 + pan);
      // Interpolation and the loss filter together delay the wave by
      // the fractional part of one period plus half a sample.
      const period = sr / f - 0.5,
        whole = Math.floor(period),
        frac = period - whole;
      const string = new Float32Array(whole + 1);
      const loss = Math.exp(-1 / (f * (0.083 + hard * 0.14 + 0.094 * space)));
      const fall = decay(
        0.086 + 0.19 * space + 0.08 * pulse + 0.064 * height - 0.047 * motion + 0.17 * bow,
      );
      const snap = decay(0.038 + 0.069 * hard),
        glide = decay(0.016 + drift * 0.029);
      const breath = decay(0.12 + 0.05 * grain);
      const split = 0.0014 + 0.011 * drift + r() * 0.0025;
      const dust = 0.12 + 0.6 * grain + 0.21 * hard;
      const warmth = 0.51 * (1 - height) ** 2;
      let pitch = (0.066 - 0.145 * height - 0.13 * drift) * (0.64 + 0.58 * pulse);
      let phase = 0,
        env = 1,
        edge = 1,
        air = 1,
        pos = 0,
        prev = 0,
        dc = 0,
        excitation = 0;
      // Scan all 16 contour points, starting at the struck position.
      for (let i = 0; i < available; i++) {
        const q = i / count,
          s = q * 15,
          k = s | 0;
        const a = flux[(k + step) & 15],
          b = flux[(k + step + 1) & 15];
        const flow = a + (b - a) * (s - k);
        const next = pos === whole ? 0 : pos + 1;
        const delayed = string[next] + frac * (string[pos] - string[next]);
        let value = 0.5 * loss * (delayed + prev);
        if (i <= whole) {
          excitation += (0.19 + 0.64 * hard) * (2 * r() - 1 - excitation);
          value += excitation * sin((0.5 * i) / whole);
        }
        string[pos] = value;
        pos = next;
        prev = delayed;
        dc += dt * 1.57 * (value - dc);
        phase += dt * (1 + pitch + drift * 0.009 * (flow - 0.5));
        pitch *= glide;
        const body = sin(phase + (0.029 + 0.161 * light) * edge * sin(phase * 2.004));
        const tap = edge * (0.13 + hard * 0.32) * sin(phase * ring);
        const core = env * (0.78 * body + (0.106 + hard * 0.36) * env * sin(phase * 2.003) + tap);
        const curve = (1 - air) * env * (0.11 + 0.38 * height) * (0.45 + flow);
        const shimmer = curve * sin(phase * (2 + split) + 0.067 * sin(phase * 0.015));
        const twin =
          sin(phase * (1 - split)) * env * (0.16 + 0.12 * drift + 0.31 * bow * (1 - air));
        const x =
          core +
          dust * (value - dc) +
          0.33 * edge * grain * sin(phase * 5.12) +
          warmth * env * sin(phase * 0.5);
        const gate = Math.min(1, i * attack, (count - 1 - i) * release);
        const j = start + i;
        left[j] += gate * l * (x + twin + 0.57 * shimmer);
        right[j] +=
          gate *
          h *
          (x + 0.69 * twin + shimmer + 0.31 * bow * env * (1 - air) * sin(phase * (1 + split)));
        send[j] += gain * gate * (0.72 * x + twin + shimmer) * (0.62 + 0.38 * pulse);
        env *= fall;
        air *= breath;
        edge *= snap;
      }
      spray(start, f, gain, height, step);
    }

    // Soft reed chords sit behind a centred plucked bass. The chord opens
    // after the impact so the first few milliseconds belong to the player.
    function sustain(t, note, gain, duration, pan, bass = false) {
      const start = index(t),
        count = index(duration),
        available = Math.min(length - start, count);
      const f = tune(note) / sr,
        attack = 1 / index(bass ? 0.013 : 0.29);
      const fade = 1 / index(duration * (bass ? 0.23 : 0.42));
      const d = decay(bass ? 0.76 - 0.43 * motion : 1.78),
        bright = decay(0.117);
      const l = gain * Math.sqrt(1 - pan),
        h = gain * Math.sqrt(1 + pan);
      let pitch = 0,
        env = 1,
        edge = 1;
      for (let i = 0; i < available; i++) {
        pitch +=
          f * (1 + (bass ? 0.032 * edge : 0.004 * drift * sin((i / sr) * 1.94 + note * 0.34)));
        const main = sin(pitch) + (bass ? 0.49 : 0.23) * sin(2 * pitch);
        const color = bass
          ? (0.22 + 0.26 * edge) * sin(3 * pitch) + edge * 0.13 * sin(5 * pitch)
          : 0.68 * sin(pitch * 1.0051) + (0.06 + 0.16 * light) * sin(pitch * 3.004);
        const x = env * Math.min(1, i * attack, (count - 1 - i) * fade) * (main + color);
        left[start + i] += l * x;
        right[start + i] += h * x;
        if (!bass) send[start + i] += gain * x * 0.58;
        env *= d;
        edge *= bright;
      }
    }

    // A membrane, tapping the rim, and a handful of grains sliding across it.
    function hit(t, kind, gain, pan, step) {
      const r = random(seed + step * 3989 + kind);
      const start = index(t),
        count = index([0.35, 0.16, 0.11][kind]),
        available = Math.min(length - start, count);
      const d = decay([0.124 - 0.064 * motion, 0.035, 0.025][kind]),
        swipe = decay(0.014);
      const attack = 1 / index([0.0013, 0.0008, 0.008][kind]);
      const l = gain * Math.sqrt(1 - pan),
        h = gain * Math.sqrt(1 + pan);
      let phase = 0,
        env = 1,
        edge = 1,
        prev = 0;
      const f = [59, 352 + 119 * flux[step & 15], 0][kind];
      for (let i = 0; i < available; i++) {
        const noise = 2 * r() - 1,
          scratch = noise - prev;
        prev = noise;
        phase += (f + 147 * edge) / sr;
        const x =
          kind === 0
            ? sin(phase) + 0.27 * sin(phase * 2.02) + 0.16 * edge * scratch
            : kind === 1
              ? 0.72 * sin(phase) + 0.31 * sin(phase * 1.59) + (0.19 + 0.7 * edge) * scratch
              : scratch;
        const y = x * env * Math.min(1, i * attack, (count - 1 - i) / (sr * 0.027));
        left[start + i] += l * y;
        right[start + i] += h * y;
        if (kind) send[start + i] += gain * y * 0.38;
        env *= d;
        edge *= swipe;
      }
    }

    // Damp and scatter the reflections. Only bowed and struck upper voices
    // enter the delay. A dotted eighth echo drifts to the other side.
    function finish() {
      const a = new Float32Array(index(0.037)),
        b = new Float32Array(index(0.053));
      const c = new Float32Array(index(0.071)),
        d = new Float32Array(index(0.089));
      let ia = 0,
        ib = 0,
        ic = 0,
        id = 0,
        u = 0,
        v = 0,
        w = 0,
        z = 0;
      const feedback = 0.45 + 0.395 * space,
        wet = 0.045 + 0.342 * space;
      const delay = index(0.45),
        fade = index(0.18);
      for (let i = 0; i < length; i++) {
        u += 0.43 * (a[ia] - u);
        v += 0.43 * (b[ib] - v);
        w += 0.43 * (c[ic] - w);
        z += 0.43 * (d[id] - z);
        const s = 0.5 * (u + v + w + z),
          x = send[i];
        a[ia] = x + feedback * (s - z);
        b[ib] = -x + feedback * (s - u);
        c[ic] = x + feedback * (s - v);
        d[id] = x + feedback * (s - w);
        if (++ia === a.length) ia = 0;
        if (++ib === b.length) ib = 0;
        if (++ic === c.length) ic = 0;
        if (++id === d.length) id = 0;
        const echo = i >= delay ? send[i - delay] * (0.045 + 0.19 * space) : 0;
        const l = left[i] + wet * (u - v) + 0.53 * echo;
        const h = right[i] + wet * (w + z) + echo;
        const gate = Math.min(1, (length - 1 - i) / fade);
        left[i] = (gate * l) / Math.sqrt(1 + 1.46 * l * l);
        right[i] = (gate * h) / Math.sqrt(1 + 1.46 * h * h);
      }
      return [left, right];
    }
    return { pluck, hit, sustain, finish };
  }

  function strike(p, x, y, strength, sr = 32000) {
    const key = Math.min(10, Math.floor(clamp(x) * 11));
    const sound = instrument(p, sr, 1.88);
    sound.pluck(
      0,
      key,
      1 - clamp(y),
      clamp(strength),
      0.351,
      0.078 * (key - 5),
      Math.min(15, Math.floor(16 * clamp(x))),
    );
    return sound.finish();
  }

  function render(p, sr = 32000, quick = false) {
    const bars = quick ? 2 : 8;
    const sound = instrument(p, sr, bars * 2.4);
    const { seed, flux, motion, density, light, grain, drift, space } = p;
    const r = random(Math.imul(seed, 7321));
    const pick = (values) => values[Math.floor(values.length * r())];
    const chord = {
      38: [53, 57, 60],
      36: [55, 60, 62],
      29: [53, 57, 62],
      31: [55, 58, 62],
      33: [55, 60, 62],
    };
    const path = pick([
      [38, 36, 29, 31],
      [38, 29, 31, 33],
      [38, 31, 36, 33],
    ]);
    // Choose the more active of two nearby sixteenths for each pickup.
    // The contour also decides whether the first answer reaches up or folds back.
    const accent = (a, b) => (flux[b] + motion * 0.26 > flux[a] + 0.13 ? b : a);
    const k1 = accent(2, 3),
      k2 = accent(5, 7),
      k3 = accent(9, 11);
    const first = pick([3, 5, 6, 8, 10]);
    const high = flux[k2] >= flux[0];
    const question = [
      first,
      first < 8 ? first + 2 : first - 2,
      high ? pick([8, 10]) : pick([3, 5]),
      high ? 8 : 4,
    ];
    const answer = high
      ? pick([
          [8, 7, 5],
          [6, 8, 5],
          [9, 7, 4],
        ])
      : pick([
          [4, 6, 8],
          [5, 7, 8],
          [3, 6, 5],
        ]);
    const swing = 0.003 + 0.021 * drift;
    const width = 0.37 + space * 1.16;
    for (let bar = 0; bar < bars; bar++) {
      const base = bar * 2.4,
        root = bar === 7 ? 38 : path[bar % 4];
      const end = bar === 7,
        sparse = bar === 3 || end,
        bloom = bar === 4 || bar === 5;
      const at = (k) => base + k * 0.15 + (k % 2 ? swing : 0);
      const drum = (k, kind, level, pan = 0) => {
        sound.hit(at(k), kind, level * (0.76 + 0.41 * flux[k]), pan, bar * 16 + k);
      };
      const pluck = (k, key, level, pan) => {
        const surface = clamp(0.04 + 0.56 * light + 0.36 * flux[k] + 0.11 * r());
        sound.pluck(at(k), key, surface, 0.48 + 0.5 * flux[k], level, pan * width, bar * 16 + k);
      };

      const under = 0.86 + motion * 0.3;
      sound.sustain(base, root, 0.113 * under, sparse ? 1.57 : 0.88, 0, true);
      chord[root].forEach((n, i) => {
        sound.sustain(
          base + 0.027 * i,
          n,
          0.036 - 0.022 * motion,
          2.37,
          [-0.58, 0.5, 0.18][i] * width,
        );
      });
      drum(0, 0, 0.187 * under);
      if (!sparse && (bar % 2 === 0 || density + motion > 0.47)) {
        const lowStep = motion > 0.51 ? accent(7, 8) : 9;
        drum(lowStep, 0, 0.115 * under);
        sound.sustain(at(lowStep), root + (bar % 2 ? 7 : 0), 0.088, 0.658, 0, true);
        if (motion + density > 1.09) drum(accent(13, 14), 0, 0.074);
        const backbeat = motion < 0.33 ? [8] : [4, 12];
        for (const k of backbeat) drum(k, 1, 0.039 + 0.053 * motion, k === 4 ? -0.28 : 0.32);
        for (let k = 1; k < 16; k++) {
          if (k % 4 === 2 || (k % 2 && r() < motion * 0.33 + flux[k] * density * 0.72)) {
            const level = (0.008 + 0.04 * grain) * (k % 2 ? 0.65 : 1);
            drum(k, 2, level, (k % 8 < 4 ? -0.52 : 0.48) + r() * 0.11);
          }
        }
      }

      if (bar === 0 || bar === 4) {
        [0, k1, k2, k3].forEach((k, j) => {
          if (j === 1 && density < 0.28 && !bloom) return;
          const key = bloom && j === 3 ? 6 : question[j];
          pluck(k, key, [0.199, 0.14, 0.178, 0.131][j], [-0.19, 0.32, -0.09, 0.24][j]);
        });
        if (bloom) pluck(k2 + 1, question[2] - 5, 0.09, 0.62);
      } else if (bar === 1 || bar === 5) {
        pluck(motion > 0.65 ? 2 : 0, answer[0], 0.159, -0.22);
        pluck(accent(5, 6), answer[1], 0.147, 0.23);
        if (density > 0.31 || bloom) pluck(accent(8, 10), bloom ? 10 : answer[2], 0.122, -0.33);
      } else if (bar === 2 || bar === 6) {
        pluck(k1, question[1] - 2, 0.134, -0.34);
        pluck(k2, 5, 0.16, 0.24);
        if (bar === 6 || density > 0.56) pluck(k3, 3, 0.122, -0.21);
      } else if (end) {
        pluck(0, 5, 0.188, -0.18);
        pluck(2, 8, 0.105, 0.42);
      } else {
        pluck(0, 3, 0.167, -0.21);
        drum(8, 1, 0.048, 0.34);
      }

      // Let one peak of the source curve spill across the stereo field.
      if (!end && (bloom || (bar % 2 === 0 && density > 0.48))) {
        const peak = accent(12, 13);
        pluck(peak, high ? 7 : 8, 0.084, -0.63);
        pluck(peak + 1, high ? 8 : 7, 0.071, 0.21);
        pluck(peak + 2, high ? 10 : 5, 0.053, 0.64);
      }
    }
    return sound.finish();
  }

  return { render, strike };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = globalThis.RippleInstrument;
