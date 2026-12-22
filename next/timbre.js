// A pitched body plus a separately playable layer of transients and overtones.
// Build once per pitch and instrument, so even a long export reuses the PCM.
const Timbre = (() => {
  const rate = 44100,
    cache = new Map();
  const sine = Float32Array.from({ length: 16384 }, (_, i) => Math.sin((i * Math.PI) / 8192));
  const wave = (phase) => sine[(phase * 16384) & 16383];
  const decay = (seconds) => Math.exp(-1 / (rate * seconds));
  const unit = (x) => Math.min(1, Math.max(0, x));
  const pitches = [293.664768, 349.228231, 391.995436, 440];
  // Duration, attack, pitch scoop, damping time, mix level.
  const voices = [
    [1.02, 0.003, -0.185, 0.235, 0.191],
    [1.32, 0.002, -0.029, 0.337, 0.162],
    [0.69, 0.001, 0.081, 0.148, 0.236],
    [1.38, 0.026, -0.078, 0.383, 0.154],
  ];

  function layers(c, tone, lane, shift) {
    const key = (shift + 1) * 16 + tone * 4 + lane;
    if (cache.has(key)) return cache.get(key);
    const [length, attack, scoop, sustain] = voices[tone];
    const frames = Math.round(length * rate);
    const pair = [c.createBuffer(1, frames, rate), c.createBuffer(1, frames, rate)];
    const body = pair[0].getChannelData(0),
      edge = pair[1].getChannelData(0);
    const step = (pitches[lane] * 2 ** shift) / rate;
    const fall = decay(sustain),
      settle = decay(tone === 3 ? 0.037 : 0.019);
    const tap = decay(tone === 2 ? 0.012 : 0.029);
    let phase = 0,
      bend = scoop,
      ring = 1,
      strike = 1;
    let seed = 6793 + key,
      low = 0;
    for (let i = 0; i < frames; i++) {
      const t = i / rate;
      const end = Math.min(1, (frames - i - 1) / (rate * 0.087));
      const a = ring * end * Math.min(1, t / attack);
      const b = ring * end * Math.min(1, t / 0.0018);
      phase += step * (1 + bend + (tone === 3 ? 0.004 : 0.0013) * wave(4.9 * t));
      if (tone === 0) {
        // A bubble snaps upward, leaving a clear octave floating over the tail.
        body[i] = a * (wave(phase) + 0.18 * wave(phase * 2.003));
        edge[i] =
          b *
          (0.41 * ring * wave(phase * 2.003) +
            0.29 * ring * wave(phase * 3.014) +
            0.32 * strike * wave(phase * 5.31 + 390 * t));
      } else if (tone === 1) {
        // The almost-unison pair beats beneath a short inharmonic glass strike.
        body[i] = a * (wave(phase) + 0.22 * wave(phase + 3.7 * t));
        edge[i] =
          b *
          (0.43 * ring * wave(phase * 2.718) +
            0.24 * wave(phase * 2.006) +
            0.32 * ring * ring * wave(phase * 5.433) +
            0.2 * strike * wave(phase * 8.07));
      } else {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const noise = seed / 2147483648 - 1;
        low += 0.34 * (noise - low);
        if (tone === 2) {
          // A dry mallet, a hollow resonator and two quickly damped bar modes.
          body[i] = a * (wave(phase) + 0.26 * ring * wave(phase * 2.001));
          edge[i] =
            b *
            (0.59 * ring * ring * wave(phase * 3.984) +
              strike * (0.37 * wave(phase * 9.12) + 0.54 * low));
        } else {
          // A breath leads into two gently diverging pitches. The octave swells
          // again at a sixteenth note (150 ms at 100 BPM).
          body[i] = a * (wave(phase) + 0.44 * wave(phase * 0.994));
          const swell = 0.64 - 0.36 * wave(t / 0.3 + 0.25);
          edge[i] =
            b *
            ((0.28 * strike + 0.05) * low +
              0.22 * wave(phase * 3.005) * ring +
              0.53 * swell * wave(phase * 2.007));
        }
      }
      ring *= fall;
      bend *= settle;
      strike *= tap;
    }
    cache.set(key, pair);
    return pair;
  }

  // A phrase can invent a new attack. Sweep the modulation index and the
  // resonant partial independently, then let the original pitch emerge.
  const blooms = new Map();
  function bloom(c, tone, lane, shift, morph) {
    const q = Math.round(unit(morph) * 47),
      key = 48 * ((shift + 1) * 16 + tone * 4 + lane) + q;
    if (blooms.has(key)) return blooms.get(key);
    const buffer = c.createBuffer(1, Math.floor(0.83 * rate), rate);
    const data = buffer.getChannelData(0),
      u = q / 47;
    const step = (pitches[lane] * 2 ** shift) / rate;
    let phase = 0,
      flutter = 0,
      d = 1,
      air = 1;
    const ratio = [1.5, 2.708, 3, 1.006][tone] + 0.07 * (u - 0.5);
    const fall = decay(0.055 + u * 0.32),
      release = decay(0.17 + u * 0.12);
    for (let i = 0; i < data.length; i++) {
      const t = i / rate;
      phase += step * (1 + 0.25 * d * (2 * u - 1));
      flutter += step * (ratio + (0.51 - u) * d);
      const edge = Math.min(1, t / 0.012, (data.length - i - 1) / 1200);
      const pulse = 0.58 + 0.42 * wave((3 + 7 * u) * t + 0.25);
      data[i] =
        air *
        edge *
        (0.72 * wave(phase + (0.08 + 0.56 * u) * d * wave(flutter)) +
          0.48 * pulse * wave(phase * 2.003 + wave(flutter * 0.5) * 0.35 * d));
      d *= fall;
      air *= release;
    }
    if (blooms.size >= 64) blooms.delete(blooms.keys().next().value);
    blooms.set(key, buffer);
    return buffer;
  }

  function play(c, m, n, t, scale = 1) {
    const lane = n.lane & 3,
      tone = n.tone & 3;
    const shift = Math.max(-1, Math.min(1, n.shift | 0));
    const power = unit(n.power ?? 0.85),
      spark = unit(n.spark ?? 0.5);
    const pair = layers(c, tone, lane, shift);
    const volume = voices[tone][4] * scale * (0.18 + 0.82 * power) * (n.reply ? 0.74 : 1);
    const brightness = 0.13 + 0.34 * power + 0.65 * spark;
    const gains = [volume, volume * brightness * (n.reply ? 0.82 : 1)];
    const evolve = Number.isFinite(n.morph);
    if (evolve) {
      gains[0] *= 0.78;
      gains[1] *= 0.61;
      gains.push(volume * (0.75 + 0.24 * spark));
    }
    let output = m;
    if (c.createStereoPanner) {
      output = c.createStereoPanner();
      output.pan.value = (lane - 1.5) * 0.2 + (n.second ? 0.19 : -0.06) + (n.reply ? 0.08 : 0);
      output.connect(m);
    }
    for (let i = 0; i < gains.length; i++) {
      const source = c.createBufferSource(),
        gain = c.createGain();
      source.buffer = i === 2 ? bloom(c, tone, lane, shift, n.morph) : pair[i];
      gain.gain.value = gains[i];
      // Give the second player and replies a slightly different articulation
      // without moving the sustained pitch away from the backing track.
      const bend = (n.second ? 0.046 : 0) + (n.reply ? 0.054 : 0) + 0.035 * (spark - 0.5);
      source.playbackRate.setValueAtTime(1 + bend, t);
      source.playbackRate.exponentialRampToValueAtTime(1, t + 0.041);
      source.connect(gain);
      gain.connect(output);
      source.start(t);
    }
  }
  return { play };
})();
