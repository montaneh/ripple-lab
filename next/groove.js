// 24 bars at 100 BPM, followed by two beats for the closing chord.
// Instruments are short, locally synthesized PCM voices. A render reuses them
// across the score, so a denser arrangement doesn't cost extra Web Audio nodes.
const Groove = (() => {
  const rate = 44100,
    tick = 0.15,
    bar = 16 * tick;
  const frames = (seconds) => Math.round(seconds * rate);
  const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);
  const decay = (time) => Math.exp(-1 / (time * rate));
  const sine = Float32Array.from({ length: 65536 }, (_, i) => Math.sin((i * Math.PI) / 32768));
  const wave = (phase) => sine[(phase * 65536) & 65535];
  const round = (x) => x / Math.sqrt(1 + x * x);
  const yieldToUI = () => new Promise((done) => setTimeout(done, 0));

  function random(seed) {
    return () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let x = Math.imul(seed ^ (seed >>> 15), seed | 1);
      x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
  }

  // All four instruments share this little four-note question. The answer
  // changes in the next bar and the last bar turns it back towards D.
  const hooks = [
    [62, 69, 74, 69],
    [69, 72, 74, 65],
    [74, 69, 67, 69],
    [65, 69, 72, 74],
    [69, 62, 65, 69],
    [74, 72, 69, 65],
    [62, 65, 69, 67],
    [65, 62, 69, 74],
  ];
  const signature = (seed) => hooks[Math.floor(random(seed)() * hooks.length)];

  function voice(seconds, attack, release, sample) {
    const data = new Float32Array(frames(seconds));
    const a = 1 / frames(attack),
      r = 1 / frames(release);
    for (let i = 0; i < data.length; i++) {
      data[i] = sample(i / rate) * Math.min(1, i * a, (data.length - 1 - i) * r);
    }
    return data;
  }

  // The transient bends up through the body of the note. Two shorter modes
  // are slightly out of tune, so the ringing tail gradually clears.
  function droplet(note, palette) {
    const f = hz(note) / rate,
      bend = [-0.22, -0.046, 0.077, -0.09][palette];
    const ratio = [3.013, 2.718, 3.97, 2.006][palette];
    const time = [0.253, 0.31, 0.165, 0.34][palette];
    const fall = decay(time),
      glide = decay(0.022),
      strike = decay(0.024);
    let a = 0,
      env = 1,
      pitch = bend,
      edge = 1;
    return voice(1.08, [0.003, 0.003, 0.0015, 0.019][palette], 0.11, (t) => {
      a += f * (1 + pitch + 0.0023 * wave(t * 4.7));
      pitch *= glide;
      env *= fall;
      edge *= strike;
      const body =
        0.89 * wave(a) + 0.35 * env * wave(a * 2.002) + 0.26 * env * env * wave(a * ratio);
      const click = 0.124 * edge * wave(a * 5.31 + 390 * t);
      return (
        env *
        (body + click + (palette === 3 ? 0.46 : 0.24) * wave(a * 0.993 + 0.075 * wave(t * 4.2)))
      );
    });
  }

  function preview(ctx, out, at, seed) {
    const buffer = ctx.createBuffer(2, frames(1.04), rate);
    const left = buffer.getChannelData(0),
      right = buffer.getChannelData(1);
    signature(seed).forEach((note, j) => {
      const sound = droplet(note, 0),
        start = frames([0, 0.154, 0.302, 0.52][j]);
      for (let i = start; i < left.length; i++) {
        const x = 0.128 * sound[i - start] * Math.min(1, (left.length - 1 - i) / frames(0.19));
        left[i] += x * (j % 2 ? 0.7 : 1);
        right[i] += x * (j % 2 ? 1 : 0.7);
      }
    });
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(out);
    source.start(at);
  }

  function kit(seed, palette) {
    // Keep timbre randomness independent of the order of the musical choices.
    const rng = random(seed ^ 0x3e76ab);
    const noise = () => rng() * 2 - 1;
    const cache = new Map();
    function sound(key, build) {
      if (!cache.has(key)) cache.set(key, build());
      return cache.get(key);
    }

    // A little overdrive before the decay keeps the kick audible on a phone.
    let a = 0,
      low = 126,
      high = 193,
      body = 1;
    const pitchDecay = decay(0.016),
      snapDecay = decay(0.003),
      tailDecay = decay(0.138);
    const kick = voice(0.32, 0.00055, 0.081, (t) => {
      a += (51.5 + low + high - t * 6) / rate;
      low *= pitchDecay;
      high *= snapDecay;
      body *= tailDecay;
      const hit = wave(a) + 0.23 * wave(2 * a - 0.06) + 0.12 * body * wave(3 * a);
      return 0.4 * body * round(1.92 * hit) + high * 0.00086 * (noise() + 0.4 * wave(4.8 * a));
    });

    function drum(frequency) {
      return sound('d' + frequency, () => {
        let p = 0,
          skin = 95,
          tap = 1,
          env = 1;
        const drop = decay(0.018),
          attack = decay(0.008),
          release = decay(0.056);
        return voice(0.26, 0.001, 0.058, (t) => {
          p += (frequency + skin) / rate;
          skin *= drop;
          tap *= attack;
          env *= release;
          return (
            env *
            (wave(p) +
              0.37 * wave(p * 1.61 + 11 * t) +
              0.23 * wave(p * 2.12) +
              tap * 0.44 * noise())
          );
        });
      });
    }

    // Several small bursts across the stereo field make one loose hand clap.
    const clap = [0.011, 0.014, 0.048].map((d) => {
      const fall = decay(d);
      let last = 0,
        filtered = 0,
        env = 1;
      return voice(0.21, 0.0005, 0.065, () => {
        const x = noise();
        filtered += 0.48 * (x - filtered);
        last += 0.16 * (filtered - last);
        env *= fall;
        return env * (2.98 * (filtered - last) + 0.17 * (x - last));
      });
    });
    const hats = [0.016, 0.038, 0.086, 0.029].map((d, j) => {
      const fall = decay(d);
      let prev = 0,
        last = 0,
        env = 1;
      return voice(d * 4.4, j === 3 ? 0.012 : 0.0007, d, (t) => {
        const n = noise();
        const bright = 0.68 * (n - prev) + 0.5 * (n - last);
        last = prev;
        prev = n;
        env *= fall;
        return env * (bright + 0.16 * (wave(t * 6167) + wave(t * 8521) + wave(t * 11071)));
      });
    });

    // A fingered bass with a bright initial pluck and a short portamento
    // into the next root. The upper harmonics settle before the fundamental.
    function bass(note, duration, target = note) {
      const f = hz(note) / rate,
        slide = hz(target) / rate - f;
      const filter = decay(0.12),
        glide = decay(0.028);
      let p = 0,
        edge = 1,
        bend = 0.072;
      return voice(duration, 0.006, Math.min(0.062, duration * 0.29), (t) => {
        const q = Math.max(0, 1 - (duration - t) / 0.108);
        p += f * (1 + bend) + slide * q * q;
        edge *= filter;
        bend *= glide;
        const x =
          wave(p) +
          0.52 * wave(2 * p + 0.017) +
          (0.092 + 0.22 * edge) * wave(3 * p) +
          edge * (0.21 * wave(4 * p) + 0.17 * wave(5 * p) + 0.087 * wave(9 * p));
        return round(1.67 * x) * (1.23 - (0.28 * t) / duration);
      });
    }

    function keys(n, pad) {
      return sound((pad ? 'p' : 'k') + n, () => {
        const f = hz(n) / rate,
          attack = decay(0.094),
          release = decay(0.29),
          fall = decay(0.66);
        let p = 0,
          tone = 1,
          hit = 1,
          env = 1;
        if (pad)
          return voice(2.62, 0.64, 0.99, (t) => {
            p += f * (1 + 0.0021 * wave(1.41 * t + n * 0.1) + 0.0034 * wave(0.52 * t));
            return (
              0.75 * wave(p) +
              0.55 * wave(p * 1.004) +
              0.32 * wave(p * 1.995) +
              0.13 * wave(p * 3.008)
            );
          });
        return voice(1.51, 0.004, 0.35, () => {
          p += f * (1 + 0.004 * hit);
          hit *= attack;
          tone *= release;
          env *= fall;
          return (
            env *
            (wave(p + 0.153 * hit * wave(p * 2.007)) +
              0.31 * wave(p * 0.995) +
              0.247 * tone * wave(3.003 * p) +
              0.12 * hit * wave(6.982 * p))
          );
        });
      });
    }

    // A quiet sung reply. Interpolate between two vowels over the note,
    // using a breathy, slightly pitched attack and delayed vibrato.
    function hum(n) {
      return sound('v' + n, () => {
        const f = hz(n),
          fall = decay(0.036);
        const bands = Array.from({ length: 10 }, (_, i) => {
          const h = i + 1;
          const peak = (center, width) => Math.exp(-(((f * h - center) / width) ** 2));
          const vowel = (one, two) =>
            0.72 / h ** 1.45 +
            (0.66 * peak(one, 218) + 0.44 * peak(two, 243) + 0.27 * peak(2630, 306)) / Math.sqrt(h);
          return [vowel(455, 1090), vowel(787, 1389)];
        });
        let p = 0,
          glide = 0.091,
          air = 0;
        return voice(0.59, 0.034, 0.216, (t) => {
          p += (f / rate) * (1 - glide + 0.008 * t * wave(t * 5.19));
          glide *= fall;
          air += 0.36 * (noise() - air);
          const mix = 0.5 - 0.5 * wave(t * 1.57 + 0.25);
          let x = 0.33 * wave(p * 1.011) + 0.35 * air + 0.17 * wave(p * 2.006 - 0.18);
          for (let h = 1; h <= 10; h++) {
            const pair = bands[h - 1];
            x += wave(p * h + 0.03 * wave(0.23 * h)) * (pair[0] + mix * (pair[1] - pair[0]));
          }
          return x;
        });
      });
    }

    const rush = [0, 1].map(() => {
      let wind = 0,
        air = 0;
      return voice(1.44, 0.12, 0.061, (t) => {
        const q = t / 1.44;
        wind += (0.07 + 0.39 * q * q) * (noise() - wind);
        air += 0.085 * (wind - air);
        return (wind - air) * q * q * (1 + 0.16 * wave(t * 7.2));
      });
    });
    const drop = (n) => sound('w' + n, () => droplet(n, palette));
    return { kick, drum, clap, hats, bass, keys, hum, rush, drop };
  }

  // One mono effects send. Diffuse it through a pair of all-pass filters
  // into four cross-coupled, damped delays with different lengths.
  async function room(left, right, send, palette) {
    for (const d of [211, 503]) {
      const line = new Float32Array(d);
      let k = 0;
      for (let i = 0; i < send.length; i++) {
        const x = send[i],
          y = line[k] - 0.64 * x;
        line[k] = x + 0.64 * y;
        send[i] = y;
        if (++k === d) k = 0;
      }
    }
    await yieldToUI();
    const lines = [1499, 1777, 2081, 2437].map((size) => new Float32Array(size));
    const [a, b, c, d] = lines,
      feedback = [0.81, 0.83, 0.74, 0.86][palette];
    let ia = 0,
      ib = 0,
      ic = 0,
      id = 0,
      u = 0,
      v = 0,
      w = 0,
      z = 0;
    for (let i = 0; i < send.length; i++) {
      if (i && i % 524288 === 0) await yieldToUI();
      u += 0.52 * (a[ia] - u);
      v += 0.52 * (b[ib] - v);
      w += 0.52 * (c[ic] - w);
      z += 0.52 * (d[id] - z);
      const x = send[i],
        s = 0.5 * (u + v + w + z);
      a[ia] = x + feedback * (s - z);
      b[ib] = x + feedback * (s - u);
      c[ic] = x + feedback * (s - v);
      d[id] = -x + feedback * (s - w);
      if (++ia === a.length) ia = 0;
      if (++ib === b.length) ib = 0;
      if (++ic === c.length) ic = 0;
      if (++id === d.length) id = 0;
      const gain = 0.91 * Math.min(1, (send.length - 1 - i) / frames(0.39));
      left[i] = gain * round(1.48 * (left[i] + 0.235 * (u + w)));
      right[i] = gain * round(1.48 * (right[i] + 0.235 * (v - z)));
    }
  }

  async function render(seed = 0, density = 0.45, palette = 0) {
    const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const ctx = new Offline(2, 128, rate);
    const buffer = ctx.createBuffer(2, frames(24 * bar + 1.2), rate);
    const left = buffer.getChannelData(0),
      right = buffer.getChannelData(1);
    const send = new Float32Array(left.length),
      low = new Float32Array(frames(bar));
    const rng = random(seed ^ 0x7596ab),
      pick = (items) => items[Math.floor(rng() * items.length)];
    const chords = {
      38: [53, 57, 60, 65],
      34: [53, 57, 62, 65],
      31: [53, 58, 62, 69],
      33: [55, 60, 62, 69],
      29: [53, 57, 62, 67],
      36: [55, 60, 62, 69],
    };
    const roots = pick([
      [38, 34, 31, 33],
      [38, 31, 34, 36],
      [38, 29, 36, 31],
      [38, 36, 34, 33],
    ]);
    const ask = signature(seed),
      answer = pick([
        [65, 67, 62, 69],
        [69, 65, 62, 60],
        [62, 65, 69, 74],
        [65, 62, 67, 65],
      ]);
    const tune = [ask, answer, [ask[2], ask[1], ask[0], 62], [67, 69, pick([72, 74, 67]), 69]];
    const pocket = pick([
      [0, 5, 8, 11, 14],
      [0, 3, 6, 10, 14],
      [0, 5, 8, 10, 13],
      [0, 3, 7, 10, 14],
    ]);
    const swing = [0.016, 0.011, 0.023, 0.014][palette] + rng() * 0.005;
    const lead = 1 - 0.39 * density;
    const inst = kit(seed, palette);
    await yieldToUI();

    function put(t, data, gain, pan = 0, wet = 0, gate = Infinity, reverse = false) {
      const start = frames(t),
        n = Math.min(data.length, frames(gate), left.length - start);
      const l = gain * Math.sqrt(1 - pan),
        r = gain * Math.sqrt(1 + pan),
        fx = gain * wet;
      const fade = Math.min(n * 0.32, frames(0.083));
      for (let i = 0; i < n; i++) {
        const index = reverse ? n - 1 - i : i;
        const x = data[index] * (index > n - 1 - fade ? (n - 1 - index) / fade : 1);
        left[start + i] += l * x;
        right[start + i] += r * x;
        send[start + i] += fx * x;
      }
    }

    function drop(t, n, g, pan, d = 0.92) {
      const note = inst.drop(n);
      put(t, note, g, pan, 0.62, d);
      put(t + 0.302, note, g * 0.142, -pan, 0.48, d * 0.75);
      put(t + 0.452, note, g * 0.12, -pan * 0.93, 0.55, d * 0.79);
    }
    function chord(t, notes, g, d, pad = false) {
      notes.forEach((n, j) => {
        const pan = [-0.42, 0.36, -0.18, 0.62][j];
        put(t + j * (pad ? 0.019 : 0.007), inst.keys(n, pad), g, pan, pad ? 0.74 : 0.44, d);
      });
    }
    function clap(t, g) {
      put(t, inst.drum(174), g * 0.168, 0.01, 0.225);
      inst.clap.forEach((x, j) =>
        put(t + [-0.007, 0.003, 0.015][j], x, g * 0.119, [-0.46, 0.39, -0.064][j], 0.38),
      );
    }
    function bubbles(t, direction, gain) {
      // A rising little glissando of air bubbles under the opening hook.
      for (let j = 0; j < 8; j++) {
        const q = j / 7,
          f = 520 + q * q * 1100;
        const chirp = voice(0.103, 0.007, 0.066, (s) => {
          const phase = f * s * (0.54 + 4.83 * s);
          return wave(phase) + 0.31 * wave(phase * 2.04);
        });
        const p = (1.36 * q - 0.68) * direction;
        put(t + 0.36 * q ** 1.42, chirp, gain * (1 - 0.55 * q), p, 0.79, 0.103, j % 3 === 0);
        put(t + 0.3 + 0.36 * q ** 1.42, chirp, gain * 0.26, -p, 0.52);
      }
    }
    function rise(end, n, amount) {
      inst.rush.forEach((x, j) => put(end - 1.44, x, 0.12 * amount, j ? 0.74 : -0.74, 0.39));
      put(end - 1.05, inst.drop(n), 0.064 * amount, 0.43, 0.66, 1.05, true);
      // Beads accelerate and converge on the centre as the sound runs backwards.
      for (let j = 0; j < 21; j++) {
        const q = j / 20,
          p = (j % 2 ? 1 : -1) * (0.89 - 0.69 * q);
        const note = pick([62, 67, 69, 74, 77]) + 12;
        put(
          end - 0.084 - 0.72 * (1 - q) ** 1.67,
          inst.drop(note),
          (0.008 + 0.018 * q) * amount,
          p,
          0.7,
          0.036 + rng() * 0.062,
          j % 3 !== 1,
        );
      }
    }

    // Render one bar at a time. Only bass needs its own temporary dry bus.
    // Pulses last less than a bar, so the sidechain resets before each downbeat.
    function arrange(i) {
      const section = i >> 2,
        b = i % 4,
        t = i * bar,
        root = roots[b],
        notes = chords[root];
      const intro = section === 0,
        hook = section === 2 || section === 4,
        peak = section === 4;
      const bridge = section === 3,
        outro = section === 5,
        end = i === 23;
      const cutoff = b === 3 || i === 22;
      const time = (k) => t + tick * k + (k % 2 === 1 ? swing : 0);
      const tom = (k, f, g, p = 0) => put(time(k), inst.drum(f), g, p, 0.24);
      const hat = (k, id, g, p) => put(time(k) + 0.001 + rng() * 0.006, inst.hats[id], g, p, 0.17);
      const kicks = [];
      low.fill(0);
      function bass(k, n, d, g, target) {
        const clip = inst.bass(n, d, target),
          start = frames(time(k) - t);
        for (let j = 0; j < clip.length && start + j < low.length; j++)
          low[start + j] += g * clip[j];
      }

      if (intro || hook || outro) {
        // The four falling notes are also the opening targets of the rhythm game.
        const positions = [0, 3, 6, b === 3 ? 8 : 10];
        positions.forEach((k, j) => {
          const n = tune[b][j],
            pan = [-0.23, 0.36, -0.16, 0.29][j];
          const g = [0.139, 0.096, 0.126, 0.1][j] * (intro ? 1 : lead);
          if (!outro || b === 0 || end || !j || j === 3)
            drop(time(k), n, g, pan, j % 2 ? 0.69 : 1.04);
          if ((hook && (j === 0 || j === 2)) || (peak && j === 1) || (i === 21 && j % 2)) {
            put(
              time(k) + 0.011,
              inst.hum(n >= 67 ? n - 12 : n),
              0.044 * lead,
              -pan,
              0.76,
              j === 2 ? 0.48 : 0.34,
            );
          }
          if (peak && j === 1 && b !== 3) drop(time(k + 1), n + 12, 0.038 * lead, -0.59, 0.38);
        });
      }
      if (intro) {
        if (b % 2 === 0) bubbles(time(12), b ? 1 : -1, 0.031);
        chord(t, notes, 0.015, 2.62, true);
        chord(time(b % 2 ? 3 : 0), notes, 0.027, 1.17);
        tom(0, 90, 0.14);
        bass(0, root, 1.18, 0.095);
        if (b >= 1) {
          tom(8, 117, 0.066, -0.23);
          tom(11, 184, 0.047, 0.41);
          for (const k of [2, 6, 10, 14]) hat(k, 1, 0.023, 0.4);
        }
        if (b >= 2) {
          kicks.push([0, 0.57], [8, 0.56]);
          clap(time(4) + 0.008, 0.57);
          if (b === 2) clap(time(12) + 0.008, 0.53);
          for (const k of [3, 7, 11, 15]) hat(k, 3, 0.041, -0.31);
        }
        if (cutoff) rise(time(16) - 0.039, 69, 0.81);
      } else if (bridge) {
        chord(t, notes, 0.022, 2.62, true);
        chord(time(3), notes, 0.031, 1.47);
        if (b < 3) {
          bass(0, root, 1.48, 0.095);
          kicks.push([0, 0.67]);
          clap(time(8) + 0.008, 0.67);
          tom(12, 123, 0.054, 0.39);
          if (b < 2) {
            drop(time(6), tune[b][2], 0.108 * lead, 0.28, 1.05);
            drop(time(10), tune[b][3], 0.081 * lead, -0.38, 0.83);
          } else {
            [62, 60, 57].forEach((n, j) =>
              put(time(3 * j), inst.hum(n), 0.054 * lead, 0.16, 0.78, 0.395),
            );
            for (const k of [4, 6, 10, 12, 14]) tom(k, 91 + k, 0.073);
          }
          if (b === 1) bubbles(time(12), 1, 0.04);
        } else {
          for (let k = 0; k < 12; k++) {
            tom(k, 103 + 7 * k, 0.046 + k * 0.004, 0.34 * wave(k * 0.33));
            if (k % 2) hat(k, 0, 0.031, -0.31);
          }
          rise(time(15), 74, 1.1);
        }
      } else if (end) {
        kicks.push([0, 0.87]);
        bass(0, root, 1.01, 0.128);
        chord(t, notes, 0.024, 1.41);
        chord(t, notes, 0.016, 2.62, true);
        tom(4, 251, 0.065, 0.34);
        tom(8, 119, 0.118);
        clap(time(8), 0.55);
        rise(time(16) - 0.042, 62, 0.78);
      } else {
        // Bass attacks anticipate the backbeat, then tuck under each kick.
        for (let k = 0; k < (cutoff ? 12 : 16); k++) {
          if (k % 4 === 0) {
            kicks.push([k, [1, 0.83, 0.94, 0.86][k / 4] * (hook ? 1 : 0.88)]);
            if (k % 8 === 4) clap(time(k) + 0.008, hook ? 1 : 0.84);
            hat(k, 0, 0.024, -0.21);
          } else if (k % 4 === 2) {
            hat(k, hook ? 2 : 1, hook ? 0.075 : 0.059, k % 8 === 2 ? 0.32 : -0.31);
          } else if (hook || k % 4 === 3 || rng() < density * 0.6) {
            hat(k, 3, (0.045 + rng() * 0.027) * (k % 4 === 1 ? 0.69 : 1), k % 8 < 4 ? 0.52 : -0.47);
          }
        }
        if (hook && b % 2 === 0) kicks.push([11, 0.46]);
        const pattern = hook ? pocket : [0, 5, 8, 11, 14];
        pattern.forEach((k, j) => {
          if (j === 4 && (!hook || cutoff)) return;
          const octave = (j === 1 && b % 2 === 0) || (j === 3 && cutoff);
          const pitch = octave ? root + 12 : j === 3 && !hook ? root + 7 : root;
          const gate = Math.min(
            [0.54, 0.315, 0.39, 0.31, 0.37][j],
            ((pattern[j + 1] ?? 16) - k) * tick - 0.046,
          );
          bass(
            k,
            pitch,
            gate,
            (octave ? 0.114 : 0.145) * (hook ? 1 : 0.87),
            j === 4 ? roots[b + 1] : pitch,
          );
        });
        tom(6, 126, 0.078, -0.28);
        tom(10, 193, 0.048, 0.36);
        if (cutoff) {
          [12, 13, 14].forEach((k, j) => clap(time(k), 0.36 + j * 0.156));
          if (i !== 11) rise(time(16) - 0.053, 62, 0.86);
        } else {
          tom(15, b % 2 ? 193 : 319, 0.053, -0.27);
          if (peak || palette === 2) tom(14, 155, 0.049, 0.27);
        }
        if (hook) {
          chord(t + 0.011, notes, 0.036, 1.02);
          chord(time(6), notes.slice(1), 0.033, 0.26);
          chord(
            time(10),
            notes.slice(0, 3).map((n) => n + 12),
            0.024,
            0.48,
          );
          chord(t, notes, 0.01, 2.62, true);
          if (peak && !cutoff) chord(time(13), notes.slice(0, 2), 0.024, 0.27);
          if (!cutoff && b % 2 === 0 && density < 0.72) {
            drop(time(13), ask[1], 0.054, 0.64, 0.32);
            drop(time(14), ask[0], 0.06, -0.52, 0.36);
          }
        } else {
          chord(time(1), notes, 0.032, 0.84);
          chord(time(8), notes.slice(1), 0.027, 0.98);
          if (section === 1) {
            if (b % 2 === 0) {
              drop(time(3), tune[b][1], 0.086 * lead, 0.34, 0.71);
              drop(time(6), tune[b][2], 0.088 * lead, -0.27, 1.03);
            }
            if (!cutoff) {
              put(time(10), inst.hum(b === 1 ? 62 : 57), 0.048 * lead, -0.17, 0.69, 0.39);
              put(time(13), inst.hum(b === 1 ? 57 : 62), 0.039 * lead, 0.24, 0.74, 0.31);
            }
          }
        }
      }

      const first = frames(t);
      for (const [k, g] of kicks) {
        const offset = frames(time(k) - t);
        for (let j = 0; j < frames(0.235); j++) {
          const env =
            g *
            Math.min(1, j / 90) *
            wave(0.25 + (0.25 * Math.max(0, j / frames(0.235) - 0.08)) / 0.92) ** 2;
          low[offset + j] *= 1 - 0.83 * env;
          left[first + offset + j] *= 1 - 0.31 * env;
          right[first + offset + j] *= 1 - 0.31 * env;
        }
        put(time(k), inst.kick, g);
      }
      for (let j = 0; j < low.length; j++) {
        left[first + j] += low[j];
        right[first + j] += low[j];
      }
    }

    for (let i = 0; i < 24; i++) {
      arrange(i);
      // The opening bars also build the instrument cache.
      if (i < 4 || i % 2 === 1) await yieldToUI();
    }
    const tail = bar * 24;
    put(tail, inst.drum(86), 0.145, 0, 0.18);
    put(tail, inst.bass(38, 0.81), 0.121);
    drop(tail, 62, 0.146, -0.23, 1.07);
    drop(tail + 0.024, 69, 0.073, 0.25, 0.94);
    chord(tail + 0.009, [50, 57, 62, 65], 0.029, 1.14);
    await room(left, right, send, palette);
    return buffer;
  }
  return { render, preview };
})();
