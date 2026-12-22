// One local mono take. Only arm() requests a device, and no input is monitored.
const Vocal = (() => {
  const loaded = new WeakSet();
  const maxSeconds = 58.8;
  let current = null;

  // Inline the worklet so an exported standalone page can still record.
  function install() {
    class MicInput extends AudioWorkletProcessor {
      constructor() {
        super();
        this.running = true;
        this.port.onmessage = () => {
          this.running = false;
        };
      }
      process(inputs) {
        if (!this.running) return false;
        const samples = inputs[0][0];
        if (samples) this.port.postMessage({ frame: currentFrame, samples });
        // Leave the output silent to avoid microphone feedback.
        return true;
      }
    }
    registerProcessor('nextbeat-mic', MicInput);
  }

  function release(s) {
    if (s.stream) {
      for (const track of s.stream.getTracks()) track.stop();
      s.stream = null;
    }
    s.source?.disconnect();
    if (s.node) {
      if (s.node.port) {
        s.node.port.onmessage = null;
        s.node.port.postMessage('stop');
        s.node.port.close();
      } else s.node.onaudioprocess = null;
      s.node.disconnect();
      s.node = null;
    }
    s.level = 0;
  }

  function receive(s, frame, samples) {
    if (current !== s || !s.stream) return;
    let energy = 0;
    for (const x of samples) energy += x * x;
    s.level = Math.min(1, Math.max(Math.sqrt(energy / samples.length) * 6, s.level * 0.94));
    if (s.origin == null) return;

    // Map by render frame, not callback arrival time. Missing blocks remain silent.
    const pos = frame - s.origin;
    const from = Math.max(0, -pos),
      to = Math.min(samples.length, s.pcm.length - pos);
    if (to > from) {
      s.pcm.set(samples.subarray(from, to), pos + from);
      s.length = Math.max(s.length, pos + to);
    }
    if (pos + samples.length >= s.pcm.length) release(s);
  }

  async function inputNode(s) {
    const { ctx } = s;
    if (ctx.audioWorklet && typeof AudioWorkletNode !== 'undefined') {
      try {
        if (!loaded.has(ctx)) {
          const url = URL.createObjectURL(
            new Blob(['(', install.toString(), ')()'], { type: 'text/javascript' }),
          );
          try {
            await ctx.audioWorklet.addModule(url);
          } finally {
            URL.revokeObjectURL(url);
          }
          loaded.add(ctx);
        }
        if (current !== s) return;
        const node = new AudioWorkletNode(ctx, 'nextbeat-mic', {
          channelCount: 1,
          channelCountMode: 'explicit',
          outputChannelCount: [1],
        });
        node.port.onmessage = ({ data }) => receive(s, data.frame, data.samples);
        return node;
      } catch {
        // Some browsers allow microphone access but disallow blob worklets.
      }
    }
    if (current !== s) return;
    const node = ctx.createScriptProcessor(1024, 1, 1);
    node.onaudioprocess = (e) => {
      e.outputBuffer.getChannelData(0).fill(0);
      const samples = e.inputBuffer.getChannelData(0);
      // The input precedes scheduled output by two alternating processor blocks.
      const frame =
        e.playbackTime > 0
          ? Math.round(e.playbackTime * ctx.sampleRate) - 2 * samples.length
          : Math.round(ctx.currentTime * ctx.sampleRate) - samples.length;
      receive(s, frame, samples);
    };
    return node;
  }

  async function connect(s) {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, autoGainControl: false, noiseSuppression: false },
    });
    if (current !== s) {
      // A browser permission prompt can outlive the user's recording attempt.
      for (const track of stream.getTracks()) track.stop();
      return;
    }
    s.stream = stream;
    const node = await inputNode(s);
    if (current !== s) return;
    s.node = node;
    s.source = s.ctx.createMediaStreamSource(stream);
    s.pcm = new Float32Array(Math.round(maxSeconds * s.ctx.sampleRate));
    s.source.connect(node);
    node.connect(s.ctx.destination);
  }

  function cancel() {
    const s = current;
    if (!s) return;
    current = null;
    s.abort?.();
    release(s);
  }

  async function arm(ctx) {
    cancel();
    if (!globalThis.navigator?.mediaDevices?.getUserMedia) {
      throw new Error('无法使用麦克风，请在支持录音的浏览器中通过 HTTPS 或 localhost 打开。');
    }
    const s = (current = { ctx, length: 0, level: 0 });
    const cancelled = new Promise((_, reject) => {
      s.abort = () => reject(new DOMException('已取消录音。', 'AbortError'));
    });
    try {
      await Promise.race([connect(s), cancelled]);
    } catch (error) {
      if (current !== s) throw error;
      current = null;
      release(s);
      if (error.name === 'NotAllowedError' || error.name === 'SecurityError') {
        throw new Error('未获得麦克风权限，请在浏览器设置中允许录音。');
      }
      if (error.name === 'NotFoundError') throw new Error('未找到麦克风，请连接后重试。');
      throw new Error('麦克风启动失败，请检查设备或关闭其他录音应用后重试。');
    } finally {
      s.abort = null;
    }
  }

  function begin(at) {
    const s = current;
    if (!s?.stream || !s.node || s.origin != null) return;
    const track = s.stream.getAudioTracks()[0];
    const { sampleRate, baseLatency, outputLatency } = s.ctx;
    // Align the sound reaching the singer with the microphone's input clock.
    const delay = (baseLatency || 0) + (outputLatency || 0) + (track?.getSettings?.().latency || 0);
    s.origin = Math.round((at + Math.min(0.5, Math.max(0, delay))) * sampleRate);
  }

  function end() {
    const s = current;
    cancel();
    if (!s?.length) return null;
    const buffer = s.ctx.createBuffer(1, s.length, s.ctx.sampleRate);
    buffer.getChannelData(0).set(s.pcm.subarray(0, s.length));
    return buffer;
  }

  return { arm, begin, end, cancel, active: () => !!current, level: () => current?.level || 0 };
})();
