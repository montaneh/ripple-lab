// Each request owns its resources, including any permission prompt still pending.
const Sensors = (() => {
  const labels = { camera: '摄像头', breath: '麦克风', midi: 'MIDI 设备' };
  const unit = (x) => Math.max(0, Math.min(1, x));
  let current = null;

  function stop() {
    const s = current;
    if (!s) return;
    current = null;
    s.cancel();
    for (const release of s.cleanup.reverse()) {
      try {
        release();
      } catch {
        /* Keep releasing the remaining devices. */
      }
    }
    s.level(0);
    if (!s.failed) s.stopped();
  }

  function listen(s, target, event, handler) {
    target.addEventListener(event, handler);
    s.cleanup.push(() => target.removeEventListener(event, handler));
  }

  async function capture(s, constraints) {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw Error('当前浏览器无法使用' + labels[s.kind] + '，请用系统浏览器打开');
    }
    const stream = await navigator.mediaDevices.getUserMedia(constraints);
    const tracks = stream.getTracks();
    const release = () => tracks.forEach((track) => track.stop());
    // getUserMedia itself cannot be cancelled. A late grant must never revive a session.
    if (current !== s) return release();
    s.cleanup.push(release);
    for (const track of tracks) listen(s, track, 'ended', stop);
    if (!tracks.some((track) => track.readyState !== 'ended'))
      throw Error('设备已断开，请重新连接');
    return stream;
  }

  function poll(s, interval, read) {
    let frame,
      last = -Infinity;
    function tick(t) {
      if (current !== s) return;
      frame = requestAnimationFrame(tick);
      if (t - last < interval) return;
      last = t;
      try {
        read(t);
      } catch {
        stop();
      }
    }
    frame = requestAnimationFrame(tick);
    s.cleanup.push(() => cancelAnimationFrame(frame));
  }

  // Keep one tiny grayscale frame. Subtract global exposure changes before
  // scoring local movement, and mirror the front camera to match the pads.
  function movement(rgba, previous, width) {
    const delta = new Int16Array(previous.length);
    let shift = 0;
    for (let i = 0, p = 0; i < previous.length; i++, p += 4) {
      const y = (rgba[p] * 2 + rgba[p + 1] * 5 + rgba[p + 2]) >> 3;
      delta[i] = y - previous[i];
      shift += delta[i];
      previous[i] = y;
    }
    shift /= previous.length;
    const zones = [0, 0, 0, 0];
    for (let i = 0; i < delta.length; i++) {
      const diff = Math.abs(delta[i] - shift);
      if (diff > 14) zones[3 - Math.floor(((i % width) * 4) / width)] += unit((diff - 14) / 40);
    }
    return zones.map((x) => (x * 4) / previous.length);
  }

  async function camera(s) {
    const stream = await capture(s, {
      audio: false,
      video: {
        facingMode: 'user',
        width: { ideal: 320 },
        height: { ideal: 240 },
        frameRate: { ideal: 24 },
      },
    });
    if (current !== s) return;
    const video = document.createElement('video');
    video.muted = video.playsInline = true;
    s.cleanup.push(() => {
      video.pause();
      video.srcObject = null;
    });
    video.srcObject = stream;
    await video.play();
    if (current !== s) return;
    const canvas = document.createElement('canvas');
    const w = (canvas.width = 80),
      h = (canvas.height = 60);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw Error('浏览器无法分析画面');
    const previous = new Uint8Array(w * h);
    const last = [-Infinity, -Infinity, -Infinity, -Infinity];
    let fresh = true,
      lane = -1,
      hit = -Infinity,
      meter = 0;
    poll(s, 40, (t) => {
      if (video.readyState < 2) return;
      ctx.drawImage(video, 0, 0, w, h);
      const zones = movement(ctx.getImageData(0, 0, w, h).data, previous, w);
      if (fresh) {
        fresh = false;
        return;
      }
      const peak = Math.max(...zones),
        next = zones.indexOf(peak);
      const power = unit(Math.sqrt(peak / 0.15));
      meter = Math.max(meter * 0.78, power);
      s.level(meter);
      if (peak < 0.008) lane = -1;
      if (peak < 0.018 || t - hit < 145 || t - last[next] < (lane === next ? 480 : 235)) return;
      lane = next;
      last[next] = hit = t;
      s.note(lane, power);
    });
  }

  // RMS controls the dynamics. Count occupied bins relative to the peak to
  // favor broad, airy attacks over a sustained pitched tone.
  function pressure(samples, spectrum, sampleRate) {
    let sum = 0,
      peak = -Infinity,
      bins = 0;
    for (const x of samples) sum += x * x;
    const end = Math.min(spectrum.length, Math.ceil((6500 * samples.length) / sampleRate));
    for (let i = 1; i < end; i++) peak = Math.max(peak, spectrum[i]);
    const cutoff = Math.max(-90, peak - 28);
    for (let i = 1; i < end; i++) if (spectrum[i] > cutoff) bins++;
    return Math.sqrt(sum / samples.length) * unit(bins / 10);
  }

  async function breath(s) {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) throw Error('浏览器不支持麦克风分析');
    // Resume within the original button gesture, even if permission takes time.
    const ctx = new Audio();
    s.cleanup.push(() => ctx.close().catch(() => {}));
    const [stream] = await Promise.all([
      capture(s, {
        video: false,
        audio: {
          echoCancellation: true,
          noiseSuppression: false,
          autoGainControl: false,
        },
      }),
      ctx.resume(),
    ]);
    if (current !== s) return;
    const source = ctx.createMediaStreamSource(stream),
      analyser = ctx.createAnalyser();
    s.cleanup.push(() => source.disconnect());
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.2;
    source.connect(analyser); // Analysis only. No path to an output or recorder.
    const wave = new Float32Array(analyser.fftSize);
    const spectrum = new Float32Array(analyser.frequencyBinCount);
    let floor = 0.001,
      envelope = 0,
      armed = true,
      hit = -Infinity,
      lane = 0;
    let quietSince = null,
      started = null;
    poll(s, 16, (t) => {
      analyser.getFloatTimeDomainData(wave);
      analyser.getFloatFrequencyData(spectrum);
      const value = pressure(wave, spectrum, ctx.sampleRate);
      envelope += (value - envelope) * (value > envelope ? 0.7 : 0.22);
      started ??= t;
      const warmup = t - started < 200;
      floor += (value - floor) * (warmup ? 0.24 : value < floor ? 0.12 : 0.006);
      const threshold = Math.max(0.003, floor * 2.5);
      const power = unit(Math.sqrt(Math.max(0, envelope - floor) / 0.06));
      s.level(power);
      if (envelope < threshold * 0.55) {
        quietSince ??= t;
        if (t - quietSince >= 80) armed = true;
      } else quietSince = null;
      if (warmup || !armed || envelope < threshold || t - hit < 260) return;
      hit = t;
      armed = false;
      s.note(lane, power);
      lane = (lane + 1) % 4;
    });
  }

  async function midi(s) {
    if (!navigator.requestMIDIAccess)
      throw Error('浏览器不支持 Web MIDI，请用支持 MIDI 的浏览器打开');
    const access = await navigator.requestMIDIAccess({ sysex: false });
    if (current !== s) return;
    const ports = (s.ports = new Set());
    const last = [-Infinity, -Infinity, -Infinity, -Infinity];
    let wheel = -Infinity,
      lastValue = 0,
      meter = 0;
    let budget = 4,
      updated = performance.now();
    function receive({ data }) {
      if (current !== s || data.length !== 3) return;
      const [status, key, value] = data,
        type = status & 0xf0;
      const t = performance.now(),
        power = value / 127;
      let lane;
      if (type === 0x90 && value) lane = key % 4;
      else if (type === 0xb0 && key === 1) {
        meter = power;
        if (value < 5) {
          lastValue = 0;
          return;
        }
        if (t - wheel < 130 || Math.abs(value - lastValue) < 5) return;
        lane = value >> 5;
        wheel = t;
        lastValue = value;
      } else return;
      // Allow a four-pad chord, then replenish one note per 60 ms.
      budget = Math.min(4, budget + (t - updated) / 60);
      updated = t;
      if (t - last[lane] < 65 || budget < 1) return;
      budget--;
      last[lane] = t;
      s.level((meter = power));
      s.note(lane, power);
    }
    function detach(input) {
      ports.delete(input);
      input.removeEventListener('midimessage', receive);
      input.close().catch(() => {});
    }
    async function attach(input) {
      if (ports.has(input) || input.state === 'disconnected') return;
      ports.add(input);
      try {
        await input.open();
        if (current === s && ports.has(input)) input.addEventListener('midimessage', receive);
        else if (!current?.ports?.has(input)) input.close().catch(() => {});
      } catch {
        ports.delete(input);
      }
    }
    s.cleanup.push(() => ports.forEach(detach));
    listen(s, access, 'statechange', ({ port }) => {
      if (port.type !== 'input') return;
      if (port.state === 'disconnected') {
        if (ports.has(port)) detach(port);
        if (!ports.size) stop();
      } else attach(port);
    });
    await Promise.all(Array.from(access.inputs.values(), attach));
    if (current !== s) return;
    if (!ports.size) throw Error('未找到可用的 MIDI 输入，请连接设备后重试');
    poll(s, 40, () => {
      if (meter) s.level((meter = meter < 0.02 ? 0 : meter * 0.7));
    });
  }

  async function start(kind, onNote, onLevel = () => {}, onStop = () => {}) {
    stop();
    const open = { camera, breath, midi }[kind];
    if (!Object.hasOwn(labels, kind)) throw Error('不支持这种输入方式');
    if (document.hidden) throw Error('请回到演奏页面后再开启输入');
    if (!window.isSecureContext)
      throw Error('请通过 HTTPS 或 localhost 打开，才能使用' + labels[kind]);
    const s = (current = {
      kind,
      cleanup: [],
      stopped: onStop,
      level: onLevel,
      note(lane, power) {
        if (current === s && s.active) onNote(lane, Math.max(0.1, unit(power)));
      },
    });
    const cancelled = new Promise((_, reject) => {
      s.cancel = () => reject(new DOMException('输入已取消', 'AbortError'));
    });
    listen(s, document, 'visibilitychange', () => {
      if (document.hidden) stop();
    });
    listen(s, window, 'pagehide', stop);
    try {
      await Promise.race([open(s), cancelled]);
      if (current !== s) throw new DOMException('输入已取消', 'AbortError');
      s.active = true;
    } catch (error) {
      if (current !== s) throw new DOMException('输入已取消', 'AbortError');
      s.failed = true;
      stop();
      const label = labels[kind];
      if (['NotAllowedError', 'SecurityError'].includes(error.name))
        throw Error('请在浏览器中允许访问' + label);
      if (error.name === 'NotFoundError') throw Error('未找到' + label + '，请连接后重试');
      if (error.name === 'NotReadableError')
        throw Error(label + '可能正被占用，请关闭其他应用后重试');
      if (error.name === 'Error') throw error;
      throw Error('暂时无法打开' + label + '，请检查设备和权限后重试');
    }
  }

  return { start, stop, kind: () => (current?.active ? current.kind : '') };
})();
