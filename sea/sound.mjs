// 下一拍 · 24 bars of 4/4 at 100 BPM, with two beats for the final chord.
// The backing track is a second mix of the original, with space for the dancers.
const DEFAULT_DURATION = 58.8,
  LOOP = 57.6,
  BAR = 2.4,
  RATE = 44100,
  SAMPLE = 24000;
const TAU = Math.PI * 2,
  { sin, exp } = Math;
const midi = (n) => 440 * 2 ** ((n - 69) / 12);
const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const chordAt = (t) => Math.floor((t + 1e-6) / BAR) % 4;
const voicings = [
  [38, 50, 53, 57, 60, 64], // Dm9
  [34, 46, 53, 57, 62, 65], // Bbmaj7
  [31, 43, 53, 58, 62, 69], // Gm9
  [33, 45, 55, 60, 64, 69], // Am7
];
const scales = [
  [57, 60, 62, 65, 67, 69, 72, 74, 77, 81],
  [57, 60, 62, 65, 67, 69, 72, 74, 77, 79],
  [55, 58, 62, 65, 67, 69, 72, 74, 77, 79],
  [57, 60, 62, 64, 67, 69, 72, 74, 76, 81],
];

// Cache short, original timbres. One source per gesture irrespective of how many
// harmonics or drum layers it contains. Live playback and bounce share buffers.
function instrumentBank(ctx) {
  const cache = new Map();
  function make(key, seconds, sample) {
    if (!cache.has(key)) {
      const b = ctx.createBuffer(1, Math.round(SAMPLE * seconds), SAMPLE);
      const a = b.getChannelData(0);
      let seed = 12757;
      for (let i = 0; i < a.length; ++i) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const t = i / SAMPLE;
        a[i] = sample(t, seed / 2147483648 - 1) * Math.min(1, (a.length - i - 1) / 600);
      }
      cache.set(key, b);
    }
    return cache.get(key);
  }
  // A glassy plucked core. Each dancer's overtones and articulation differ.
  function hand(who, bright) {
    const ratio = [2.01, 3, 1.002, 2.66, 4.01, 1.5][who];
    const bend = [0.94, -0.38, -1.07, 0.53, -0.61, 0.39][who];
    return make('h' + who + bright, 1.16, (t, noise) => {
      const p = TAU * 440 * t + bend * exp(-t * 79) + 0.15 * sin(t * 27);
      const glow = bright ? 1 : 0.58;
      const ring = sin(ratio * p) * (0.35 + 0.06 * who) + 0.19 * sin(4.011 * p);
      const tone = sin(p + glow * 0.57 * exp(-t * 18) * sin(p * 2.003));
      const air = 0.19 * sin(p * 0.997) + glow * ring * exp(-t * 4) + 0.14 * noise * exp(-t * 128);
      return 0.85 * (tone + air) * clamp(t * 195) * exp(-t * 4.55);
    });
  }
  // Five families of partner sounds. Cache a bounded set of colour variations
  // even if the room stays live for hours. The score carries all the choices.
  function duet(form, color) {
    const family = Math.min(4, Math.floor(form * 5)),
      shade = Math.round(color * 4);
    const hue = shade * 0.25;
    const decay = [4.0, 5.1, 2.45, 4.65, 2.15][family];
    const rise = [0.005, 0.003, 0.043, 0.008, 0.063][family];
    return make('d' + family + shade, 1.56, (t, noise) => {
      const flutter = 0.14 * sin((22 + 8 * hue) * t);
      const p = TAU * 440 * t + flutter;
      const flash = exp(-t * (5 + 6 * hue));
      const sparkle = 0.18 + 0.64 * hue;
      let tone;
      switch (family) {
        case 0: // tuned glass
          tone = 0.9 * sin(p) + 0.37 * sin(p * 2.008) + sparkle * flash * sin(p * 3.997);
          break;
        case 1: // a struck tine and its resonating box
          tone =
            0.78 * sin(p) + 0.52 * sin(0.5 * p) + flash * (sparkle * sin(2.74 * p) + 0.24 * noise);
          break;
        case 2: // a breath opening into a vowel
          tone =
            sin(p + sparkle * (1.35 - 0.65 * sin(12 * t)) * sin(p * 2.001)) +
            0.27 * sin(p * 0.993) +
            0.11 * noise * flash;
          break;
        case 3: {
          // bending droplets
          const q = p + (2.3 + hue) * exp(-t * 30) - 3.7 * exp(-t * 100);
          tone = sin(q) + 0.36 * sin(q * 2.014) + sparkle * flash * sin(q * 3.5);
          break;
        }
        default: // a slowly spreading pair of bowed notes
          tone =
            0.78 * sin(p) +
            0.46 * sin(p * (0.997 - 0.007 * hue)) +
            0.32 * sin(p * 2.005) +
            sparkle * 0.43 * sin(3 * p + sin(t * 13));
      }
      return tone * clamp(t / rise) * exp(-t * decay) * clamp((1.56 - t) * 3.6);
    });
  }
  function shimmer() {
    return make('pair', 1.52, (t) => {
      const p = TAU * 880 * t + 0.23 * sin(27 * t);
      return (
        (0.6 * sin(p) + 0.4 * sin(p * 0.994) + 0.32 * sin(2.007 * p)) *
        clamp(t * 12) *
        exp(-t * 2.72) *
        clamp((1.52 - t) * 4.2)
      );
    });
  }
  // A torso movement opens the chord from the lower register upwards.
  function body(chord, side) {
    const pitches = voicings[chord].map(midi);
    return make('b' + chord + side, 1.12, (t) => {
      const p = TAU * pitches[0] * t + 0.54 * (1 - exp(-t * 40));
      const bass = (0.65 * sin(p) + 0.4 * sin(2 * p) + 0.18 * sin(3 * p)) * exp(-t * 3.66);
      let keys = 0;
      for (let i = 2; i < pitches.length; ++i) {
        const a = t - (side ? i - 2 : 5 - i) * 0.014;
        if (a < 0) continue;
        const q = TAU * pitches[i] * a + 0.09 * sin(17 * a + i);
        keys +=
          (0.84 * sin(q + 0.55 * exp(-a * 8) * sin(q * 2)) + 0.32 * sin(q * 1.004)) *
          clamp(a * 40) *
          exp(-a * 2.9) *
          (i === 5 && !side ? 0.11 : 0.36);
      }
      return (bass * clamp(t * 80) + keys) * clamp((1.12 - t) * 5);
    });
  }
  // Wood, skin and rattle. Alternate sides of the floor have different shells.
  function foot(who, side) {
    const pitch = (side ? 154 : 85) * [1, 1.12, 0.89, 1.25, 0.96, 1.19][who];
    let prev = 0;
    return make('f' + who + side, 0.375, (t, noise) => {
      const p = TAU * (t * pitch + 2.2 * (1 - exp(-t * 66)) + 1.23 * (1 - exp(-t * 19)));
      const shell =
        (sin(p) + 0.41 * sin(1.624 * p) + 0.21 * sin(2.176 * p)) * exp(-t * (side ? 19 : 15));
      const skin = 0.46 * sin(p * 3.735) * exp(-t * 98) + 0.31 * noise * exp(-t * 126);
      const rattle = (noise - prev) * exp(-t * (side ? 28 : 47)) * (side ? 0.42 : 0.19);
      prev = noise;
      return (shell + skin + rattle) * clamp(t * 940);
    });
  }
  return { hand, body, foot, duet, shimmer };
}

function impulse(ctx) {
  const b = ctx.createBuffer(2, SAMPLE * 1.24, SAMPLE);
  let seed = 41849;
  for (let c = 0; c < 2; c++) {
    const a = b.getChannelData(c);
    let memory = 0;
    for (let i = 0; i < a.length; ++i) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      memory = 0.63 * memory + 0.37 * (seed / 2147483648 - 1);
      const t = i / SAMPLE;
      a[i] = memory * exp(-t * 4.4) * clamp((t - 0.012) * 48);
    }
  }
  // ConvolverNode requires its impulse to match the rendering sample rate.
  if (ctx.sampleRate === SAMPLE) return b;
  const out = ctx.createBuffer(2, Math.round(ctx.sampleRate * 1.24), ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const a = b.getChannelData(c),
      z = out.getChannelData(c);
    for (let i = 0; i < z.length; ++i) {
      const p = (i * SAMPLE) / ctx.sampleRate,
        j = Math.floor(p);
      z[i] = a[j] + ((a[j + 1] || 0) - a[j]) * (p - j);
    }
  }
  return out;
}

const limiter = Float32Array.from({ length: 4097 }, (_, idx) => {
  const x = idx / 2048 - 1;
  return Math.abs(x) < 0.63
    ? x
    : Math.sign(x) * (0.63 + 0.32 * Math.tanh((Math.abs(x) - 0.63) / 0.32));
});

// Overlay the two-beat resolving chord on the start of the next 24 bars.
// Both land on D minor. The sample immediately after the loop cut now also
// starts the loop, with no inserted silence or drifting beat grid.
function foldTail(bed) {
  const cut = Math.round(LOOP * bed.sampleRate);
  const length = Math.min(cut, bed.length - cut);
  for (let channel = 0; channel < bed.numberOfChannels; channel++) {
    const a = bed.getChannelData(channel);
    for (let i = 0; i < length; i++) a[i] = a[cut + i] + a[i] * (0.66 + (0.34 * i) / length);
  }
  return bed;
}

// Shared arrangement for taps, replay, and offline export. Times in a take are
// relative to its start. baseTime keeps the original harmony when taking a slice.
function arrange(bank, emit, duration, baseTime) {
  const density = { hand: 0, body: 0, foot: 0 },
    last = { hand: -10, body: -10, foot: -10 };
  const replyAt = new Float64Array(6).fill(-10);
  return function play(e, at) {
    const { type } = e,
      t = Number(e.t);
    if (!(t >= 0 && t < duration) || !Object.hasOwn(density, type)) return;
    const x = clamp(+e.x || 0),
      y = clamp(+e.y || 0),
      power = clamp(+e.power || 0);
    const who = clamp(e.who | 0, 0, 5),
      chord = chordAt(baseTime + t);
    const pan = (x - 0.5) * 1.36 + [0, 0.13, -0.13, 0.05, -0.05, 0.02][who];
    const side = +(x >= 0.5);
    density[type] *= exp(
      -Math.max(0, t - last[type]) / (type === 'body' ? 0.39 : type === 'hand' ? 0.25 : 0.12),
    );
    const strength = (0.3 + 0.7 * Math.sqrt(power)) / Math.sqrt(1 + density[type]);
    density[type] += 0.55 + 0.45 * power;
    last[type] = Math.max(last[type], t);
    if (type === 'body') {
      emit(at, bank.body(chord, side), 0.178 * strength, pan * 0.38, 1, -0.22 * pan);
    } else if (type === 'foot') {
      emit(at, bank.foot(who, side), 0.232 * strength, pan * 0.68, 0.95 + 0.11 * power);
    } else {
      const index = clamp(Math.round((1 - y) * 7.9 + (x - 0.5) * 3 + 0.5), 0, 9);
      const note = scales[chord][index];
      if (e.pair) {
        const color = clamp(+(e.color ?? 0.62)),
          form = clamp(+(e.form ?? 0.12));
        const step = clamp(e.step | 0, 0, 6),
          harmony = clamp(+e.harmony || 0, -1, 1);
        const arc = sin(step * 1.39 + form * TAU);
        const place = clamp(0.76 * pan + 0.32 * arc, -0.91, 0.91);
        // The first note announces the meeting. The other voices spiral
        // between the two players, carrying a softer, harmonized answer.
        const accent = step === 0 ? 1.13 : 0.91 + 0.1 * arc;
        const delay = 0.08 + 0.076 * form + 0.024 * color;
        const answerIndex = clamp(index + Math.round(3 * harmony), 0, 9);
        const answer = scales[chordAt(baseTime + t + delay)][answerIndex];
        emit(
          at,
          bank.duet(form, color),
          0.212 * strength * accent,
          place,
          midi(note) / 440,
          -0.47 * place + 0.23 * harmony,
        );
        emit(
          at + delay,
          bank.shimmer(),
          (0.074 + 0.047 * color) * strength,
          -place,
          midi(answer) / 440,
          place * (1.0 + 0.6 * form),
        );
        if (step === 0) {
          emit(
            at + 0.026,
            bank.body(chord, +(harmony >= 0)),
            0.081 * strength,
            place * -0.38,
            1,
            0.21 * place,
          );
        }
      } else {
        const sample = bank.hand(who, +(power > 0.58));
        emit(at, sample, 0.221 * strength, pan, midi(note) / 440, -0.38 * pan);
        if (power > 0.53 && t - replyAt[who] > 0.5 && density.hand < 3.6) {
          const reply = Math.ceil((baseTime + t + 0.24 - 1e-8) / 0.3) * 0.3;
          const next = scales[chordAt(reply)][index + (index > 5 ? -2 : 2)];
          emit(
            at + reply - baseTime - t,
            sample,
            0.092 * strength,
            -pan * 0.91,
            midi(next) / 440,
            pan * 0.33,
          );
          replyAt[who] = t;
        }
      }
    }
  };
}

function graph(ctx, out, bed, ir, position, remaining, bare, live) {
  const sum = ctx.createGain(),
    stage = ctx.createGain(),
    wet = ctx.createGain();
  const room = ctx.createConvolver(),
    limit = ctx.createWaveShaper(),
    gate = ctx.createGain();
  room.buffer = ir;
  limit.curve = limiter;
  stage.connect(sum);
  stage.connect(room).connect(wet).connect(sum);
  wet.gain.value = 0.33;
  sum.connect(limit).connect(gate).connect(out);
  const backing = ctx.createBufferSource(),
    bedGain = ctx.createGain();
  backing.buffer = bed;
  backing.loop = true;
  backing.loopEnd = LOOP;
  bedGain.gain.value = bare ? 0 : 0.89;
  backing.connect(bedGain).connect(sum);
  const origin = ctx.currentTime,
    end = origin + remaining;
  const rise = Math.min(0.009, remaining * 0.16);
  gate.gain.setValueAtTime(0, origin);
  gate.gain.linearRampToValueAtTime(1, origin + rise);
  if (Number.isFinite(end)) {
    gate.gain.setValueAtTime(1, end - Math.min(0.1, remaining * 0.36));
    gate.gain.linearRampToValueAtTime(0, end - Math.min(0.003, remaining * 0.04));
  }
  if (!bare || live) {
    backing.start(origin, position % LOOP);
    if (Number.isFinite(end)) backing.stop(end);
  }
  function setBare(value) {
    bedGain.gain.setTargetAtTime(value ? 0 : 0.89, ctx.currentTime, 0.025);
  }
  return { stage, backing, gate, end, setBare };
}

function liveMix(ctx, out, bed, bank, ir, offset, bare, duration, baseTime) {
  const { stage, backing, gate, end, setBare } = graph(
    ctx,
    out,
    bed,
    ir,
    baseTime + offset,
    duration - offset,
    bare,
    true,
  );
  const sources = new Set([backing]);
  function emit(at, buffer, gain, pan, rate = 1, sweep = 0) {
    if (at >= end) return;
    const src = ctx.createBufferSource(),
      amp = ctx.createGain(),
      pos = ctx.createStereoPanner();
    src.buffer = buffer;
    src.playbackRate.value = rate;
    amp.gain.value = gain;
    pos.pan.setValueAtTime(pan, at);
    if (sweep) pos.pan.linearRampToValueAtTime(clamp(pan + sweep, -1, 1), at + 0.46);
    src.connect(amp).connect(pos).connect(stage);
    sources.add(src);
    src.onended = () => sources.delete(src);
    src.start(at);
  }
  const schedule = arrange(bank, emit, duration, baseTime);
  function stop() {
    const now = ctx.currentTime;
    gate.gain.cancelScheduledValues(now);
    gate.gain.setTargetAtTime(0, now, 0.003);
    for (const src of sources) src.stop(now + 0.02);
    sources.clear();
    setTimeout(() => gate.disconnect(), 65);
  }
  return { play: (e) => schedule(e, ctx.currentTime), stop, setBare };
}

function wavHeader(n) {
  const bin = new ArrayBuffer(44),
    view = new DataView(bin);
  function str(i, s) {
    for (const ch of s) view.setUint8(i++, ch.charCodeAt(0));
  }
  str(0, 'RIFF');
  view.setUint32(4, 36 + n * 4, true);
  str(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 2, true);
  view.setUint32(24, RATE, true);
  view.setUint32(28, RATE * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 16, true);
  str(36, 'data');
  view.setUint32(40, n * 4, true);
  return bin;
}

// Mix short windows instead of allocating several full-length stereo buffers.
// Each window replays enough history for the entire 1.24 s impulse response.
// Work in global frame indices so held notes survive a window boundary.
const PAN = Float32Array.from({ length: 2049 }, (_, i) => sin((i * Math.PI) / 4096));
const BLOCK = RATE * 12,
  HISTORY = Math.ceil(RATE * 1.28);
async function renderWindow(bed, ir, voices, baseTime, bare, frames, start) {
  const count = Math.min(frames - start, BLOCK);
  const lead = Math.min(start, HISTORY),
    from = start - lead,
    to = start + count;
  const ctx = new OfflineAudioContext(2, count + lead, RATE);
  const { stage } = graph(
    ctx,
    ctx.destination,
    bed,
    ir,
    baseTime + from / RATE,
    (frames - from) / RATE,
    bare,
    false,
  );
  const b = ctx.createBuffer(2, ctx.length, RATE);
  const left = b.getChannelData(0),
    right = b.getChannelData(1);
  let yieldAt = performance.now() + 34;
  for (const v of voices) {
    if (v.stop <= from || v.start >= to) continue;
    const a = v.buffer.getChannelData(0);
    const stop = Math.min(v.stop, to);
    for (let i = Math.max(from, v.start); i < stop; ++i) {
      const elapsed = i - v.start,
        p = elapsed * v.step,
        j = p | 0;
      const sample = v.gain * (a[j] + (a[j + 1] - a[j]) * (p - j));
      const angle = Math.round(1024 * (1 + v.pan + v.dp * Math.min(elapsed, 0.46 * RATE)));
      left[i - from] += sample * PAN[2048 - angle];
      right[i - from] += sample * PAN[angle];
    }
    if (performance.now() > yieldAt) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      yieldAt = performance.now() + 34;
    }
  }
  const track = ctx.createBufferSource();
  track.buffer = b;
  track.connect(stage);
  track.start();
  const rendered = await ctx.startRendering();
  const l = rendered.getChannelData(0),
    r = rendered.getChannelData(1);
  const part = new DataView(new ArrayBuffer(4 * count));
  for (let i = 0; i < count; ++i) {
    part.setInt16(4 * i, Math.round(l[i + lead] * 32767), true);
    part.setInt16(4 * i + 2, Math.round(r[i + lead] * 32767), true);
  }
  return new Blob([part]);
}

async function renderTake(bed, bank, ir, events, bare, duration, baseTime) {
  const frames = Math.max(1, Math.round(duration * RATE));
  const voices = [];
  function emit(at, buffer, gain, pan, rate = 1, sweep = 0) {
    const start = Math.round(at * RATE);
    if (start >= frames) return;
    const step = (rate * buffer.sampleRate) / RATE;
    const stop = start + Math.floor((buffer.length - 1) / step);
    const dp = (clamp(pan + sweep, -1, 1) - pan) / (0.46 * RATE);
    voices.push({ buffer, start, stop, step, gain, pan, dp });
  }
  const schedule = arrange(bank, emit, duration, baseTime);
  for (const e of [...events].sort((a, b) => a.t - b.t)) schedule(e, +e.t);
  const parts = [wavHeader(frames)];
  for (let i = 0; i < frames; i += BLOCK) {
    parts.push(await renderWindow(bed, ir, voices, baseTime, bare, frames, i));
  }
  return new Blob(parts, { type: 'audio/wav' });
}

export async function prepareSound() {
  const ctx = new AudioContext({ latencyHint: 'interactive' });
  try {
    const unlocked = ctx.resume();
    const response = await fetch(new URL('./bed.mp3', import.meta.url));
    if (!response.ok) throw Error('无法读取《下一拍》伴奏');
    const decoder = new OfflineAudioContext(2, 128, RATE);
    const bed = foldTail(await decoder.decodeAudioData(await response.arrayBuffer()));
    await unlocked;
    const bank = instrumentBank(ctx),
      volume = ctx.createGain();
    const liveIR = impulse(ctx),
      offlineIR = ctx.sampleRate === RATE ? liveIR : impulse(decoder);
    volume.connect(ctx.destination);
    let current;
    function stop() {
      current?.stop();
      current = null;
    }
    function start(tSec = 0, bare = false, duration = Infinity, baseTime = 0) {
      stop();
      if (ctx.state !== 'running') ctx.resume();
      const offset = Math.max(+tSec || 0, 0);
      if (offset < duration)
        current = liveMix(ctx, volume, bed, bank, liveIR, offset, bare, duration, baseTime);
    }
    function play(e) {
      current?.play(e);
    }
    function setVolume(v01) {
      volume.gain.setTargetAtTime(clamp(+v01 || 0), ctx.currentTime, 0.015);
    }
    async function exportWav(events, bare = false, duration = DEFAULT_DURATION, baseTime = 0) {
      if (!Number.isFinite(duration)) duration = DEFAULT_DURATION;
      return renderTake(bed, bank, offlineIR, events, bare, duration, baseTime);
    }
    return { start, stop, play, setVolume, exportWav, setBare: (v) => current?.setBare(v) };
  } catch (err) {
    ctx.close();
    throw err;
  }
}
