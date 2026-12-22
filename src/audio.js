const Sound = (() => {
  const RATE = 44100;
  const ROOM_SECONDS = 1.45;
  const MAX_VOICES = 24;
  const clamp = (x, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
  let context,
    live,
    volume = 0.75;

  // The mix enters at 1/4 gain. Restore unity below the knee and round off loud chords.
  const curve = Float32Array.from({ length: 4097 }, (_, i) => {
    const x = i / 512 - 4;
    if (Math.abs(x) <= 0.55) return x;
    return Math.sign(x) * (0.55 + 0.4 * Math.tanh((Math.abs(x) - 0.55) / 0.4));
  });

  // A repeatable stereo room with damped diffusion and two wider, audible echoes.
  function makeRoom(ctx, mix) {
    const rate = ctx.sampleRate;
    const ir = ctx.createBuffer(2, Math.ceil(rate * ROOM_SECONDS), rate);
    const reflections = [
      [0.031, 0.069, 0.248, 0.565],
      [0.043, 0.082, 0.323, 0.622],
    ];
    const levels = [0.12, -0.09, 0.22, 0.065];
    const scale = 0.009 * Math.sqrt(RATE / rate);
    let seed = 7193;
    for (let ch = 0; ch < 2; ch++) {
      const data = ir.getChannelData(ch);
      let noise = 0;
      for (let i = Math.floor(rate * 0.018); i < data.length; i++) {
        seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
        noise += 0.32 * (seed / 2147483648 - 1 - noise);
        const t = i / rate - 0.018;
        data[i] = noise * scale * Math.min(1, t * 26) * Math.exp(-4.8 * t);
      }
      reflections[ch].forEach((time, i) => {
        data[Math.round(rate * time)] += levels[i];
      });
    }
    const room = ctx.createConvolver();
    room.normalize = false;
    room.buffer = ir;
    room.connect(mix);
    return room;
  }

  function makeBus(ctx, value) {
    const mix = ctx.createGain();
    const limiter = ctx.createWaveShaper();
    const master = ctx.createGain();
    mix.gain.value = 0.25;
    limiter.curve = curve;
    master.gain.value = value;
    mix.connect(limiter).connect(master).connect(ctx.destination);
    return { ctx, mix, master, volume: value, notes: [], room: null };
  }

  function strike(bus, event, settings, at) {
    const { ctx, mix } = bus;
    const { hz, kind } = event;
    if (!Number.isFinite(hz) || hz <= 0 || event.gain <= 0) return;
    const bright = clamp(event.brightness ?? 0.5);
    const space = clamp(settings.space ?? 0.35);
    const voice = kind === 'bell' ? 'bell' : settings.voice;
    const length = clamp(settings.decay ?? 1.3, 0.3, 3.5);
    const tail = length * (kind === 'drag' ? 0.65 : kind === 'pulse' ? 0.8 : 1);
    const ceiling = Math.min(14000, ctx.sampleRate * 0.45);

    // Fade old tails first. Discard excess attacks at the same instant.
    bus.notes = bus.notes.filter((note) => note.end > at);
    if (bus.notes.length >= MAX_VOICES) {
      const oldest = bus.notes[0];
      if (at - oldest.at < 0.03) return;
      bus.notes.shift();
      oldest.out.gain.setTargetAtTime(0, at, 0.004);
      oldest.sources.forEach((source) => source.stop(at + 0.024));
    }

    const out = ctx.createGain();
    const note = { at, end: at, out, sources: [] };
    bus.notes.push(note);
    const balance = clamp((260 / hz) ** 0.32, 0.46, 1.14);
    out.gain.value = 0.245 * clamp(event.gain ?? 1) * balance;
    if (ctx.createStereoPanner) {
      const panner = ctx.createStereoPanner();
      panner.pan.value = clamp(event.pan ?? 0, -1, 1);
      out.connect(panner).connect(mix);
    } else {
      out.connect(mix);
    }
    if (space > 0) {
      bus.room ??= makeRoom(ctx, mix);
      const send = ctx.createGain();
      send.gain.value = space;
      out.connect(send).connect(bus.room);
    }

    // Each resonant mode has its own attack, decay, and optional pitch glide.
    function mode(ratio, peak, seconds, attack, from = 1, glide = 0) {
      const freq = hz * ratio;
      if (Math.max(freq, freq * from) >= ceiling || peak <= 0) return;
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      const end = at + seconds;
      osc.frequency.setValueAtTime(freq * from, at);
      if (glide) osc.frequency.exponentialRampToValueAtTime(freq, at + glide);
      env.gain.setValueAtTime(0, at);
      env.gain.linearRampToValueAtTime(peak, at + attack);
      env.gain.exponentialRampToValueAtTime(peak * 0.32, at + attack + (seconds - attack) * 0.28);
      env.gain.exponentialRampToValueAtTime(peak * 0.0003, end);
      env.gain.linearRampToValueAtTime(0, end + 0.005);
      osc.connect(env).connect(out);
      osc.start(at);
      osc.stop(end + 0.006);
      note.sources.push(osc);
      note.end = Math.max(note.end, end + 0.006);
    }

    switch (voice) {
      case 'glass':
        mode(1, 0.78, tail, 0.006);
        mode(1.004, 0.19, tail * 0.84, 0.012);
        mode(2.003, 0.14 + bright * 0.2, tail * 0.73, 0.004);
        mode(2.718, 0.07 + bright * 0.19, tail * 0.55, 0.002);
        mode(5.39, bright * 0.13, tail * 0.25, 0.002);
        break;
      case 'wood':
        mode(1, 1.08, tail * 0.72, 0.002, 1.03, 0.018);
        mode(2, 0.14 + bright * 0.24, tail * 0.36, 0.002);
        mode(3.97, 0.1 + bright * 0.29, tail * 0.19, 0.001);
        mode(9.12, 0.06 + bright * 0.2, 0.046, 0.001, 1.14, 0.014);
        break;
      case 'cloud': {
        const swell = Math.min(0.14, tail * 0.21);
        mode(0.997, 0.54, tail, swell);
        mode(1.003, 0.54, tail, swell * 1.2);
        mode(2, 0.17 + bright * 0.17, tail * 0.96, swell * 1.5);
        mode(3.006, bright * 0.14, tail * 0.85, swell * 1.8);
        break;
      }
      case 'bell':
        mode(1, 0.91, tail, 0.012);
        mode(2.004, 0.16 + bright * 0.18, tail * 0.57, 0.007);
        mode(3.01, 0.07 + bright * 0.1, tail * 0.31, 0.005);
        break;
      default:
        mode(1, 1, tail, 0.006, 0.84, 0.025);
        mode(1.998, 0.12 + bright * 0.27, tail * 0.62, 0.004, 0.86, 0.022);
        mode(3.012, 0.035 + bright * 0.12, tail * 0.34, 0.003, 0.9, 0.018);
        mode(1.55 + 420 / hz, 0.09 + bright * 0.15, 0.115, 0.004, 0.45, 0.061);
    }
  }

  function start() {
    if (!context || context.state === 'closed') {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) throw new Error('Web Audio is unavailable');
      context = new Audio({ latencyHint: 'interactive' });
      live = null;
    }
    if (context.state !== 'running') context.resume().catch(() => {});
    return context;
  }

  function level(value) {
    volume = clamp(value);
    if (!live || live.volume === volume) return;
    live.volume = volume;
    live.master.gain.setTargetAtTime(volume, context.currentTime, 0.012);
  }

  function play(event, settings, offsetSec = 0) {
    if (!context) return;
    level(settings.volume ?? volume);
    live ??= makeBus(context, volume);
    strike(live, event, settings, context.currentTime + Math.max(0, offsetSec));
  }

  function stop() {
    if (!live) return;
    const old = live;
    live = null;
    const now = context.currentTime;
    old.master.gain.setTargetAtTime(0, now, 0.004);
    for (const note of old.notes) {
      for (const osc of note.sources) osc.stop(now + 0.025);
    }
    setTimeout(() => {
      old.master.disconnect();
      old.mix.disconnect();
      old.room?.disconnect();
    }, 50);
  }

  function wav(buffer) {
    const size = buffer.length * 4;
    const bytes = new ArrayBuffer(44 + size);
    const view = new DataView(bytes);
    const tag = (at, text) => {
      for (let i = 0; i < text.length; i++) view.setUint8(at + i, text.charCodeAt(i));
    };
    tag(0, 'RIFF');
    view.setUint32(4, 36 + size, true);
    tag(8, 'WAVEfmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 2, true);
    view.setUint32(24, RATE, true);
    view.setUint32(28, RATE * 4, true);
    view.setUint16(32, 4, true);
    view.setUint16(34, 16, true);
    tag(36, 'data');
    view.setUint32(40, size, true);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      for (let i = 0; i < buffer.length; i++) {
        const sample = clamp(data[i], -1, 1) * Math.min(1, (buffer.length - 1 - i) / 882);
        view.setInt16(44 + 4 * i + 2 * ch, Math.round(sample * 32767), true);
      }
    }
    return new Blob([bytes], { type: 'audio/wav' });
  }

  async function render(events, settings, durationSeconds) {
    const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!Offline) throw new Error('Offline Web Audio is unavailable');
    const score = events.filter((event) => Number.isFinite(event.t)).sort((a, b) => a.t - b.t);
    const tail =
      clamp(settings.decay ?? 1.3, 0.3, 3.5) + ((settings.space ?? 0.35) > 0 ? ROOM_SECONDS : 0);
    const seconds = Math.max(durationSeconds, (score.at(-1)?.t ?? 0) + tail) + 0.05;
    const ctx = new Offline(2, Math.ceil(seconds * RATE), RATE);
    const bus = makeBus(ctx, clamp(settings.volume ?? volume));
    for (const event of score) strike(bus, event, settings, Math.max(0, event.t));
    return wav(await ctx.startRendering());
  }

  return { start, time: () => context?.currentTime ?? 0, play, level, stop, render };
})();
