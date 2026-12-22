// MediaPipe pose coordinates are unmirrored. Outputs face the player like a mirror.
const clamp = (n, min = 0, max = 1) => Math.max(min, Math.min(max, n));
const mix = (a, b, t) => a + (b - a) * t;
const visible = (p) => p && p.visibility >= 0.55 && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1;
const smooth = (a, b, t) => (a && b ? { x: mix(a.x, b.x, t), y: mix(a.y, b.y, t) } : b);

// Kept independent of video capture so gestures can be replayed with synthetic landmarks.
function dancerTracker(dancer, onMove, onNote) {
  let previousTime, center, neutral, width, activeHand;
  const joints = [],
    strokes = [],
    feet = [],
    played = new Map();
  return (pose, now, aspect = 4 / 3) => {
    const dt = now - previousTime;
    previousTime = now;
    if (!pose || dt > 300) {
      joints.length = strokes.length = feet.length = 0;
      center = neutral = width = activeHand = undefined;
    }
    const alpha = dt > 0 ? 1 - Math.exp(-dt / 50) : 1;
    for (const i of [11, 12, 15, 16, 23, 24, 27, 28]) {
      const p = pose?.[i];
      joints[i] = visible(p) ? smooth(joints[i], { x: 1 - p.x, y: p.y }, alpha) : undefined;
    }

    const [left, right] = [joints[11], joints[12]];
    const shoulders = left && right && smooth(left, right, 0.5);
    // Measure travel in shoulder widths, independent of distance to the camera.
    const distance = (a, b) => Math.hypot((b.x - a.x) * aspect, b.y - a.y);
    if (shoulders) {
      const span = clamp(distance(left, right), 0.14, 0.8);
      width = mix(width ?? span, span, 0.14);
    }
    const unit = width ?? 0.32;
    const emit = (type, p, power, cooldown) => {
      if (now - (played.get(type) ?? -Infinity) < cooldown) return;
      played.set(type, now);
      onNote({ type, x: p.x, y: p.y, power: clamp(power, 0.18, 1), dancer });
    };
    // A stroke has to move away from its own starting point. Jitter does not accumulate.
    const stroke = (id, p, origin, type, minimum, cooldown) => {
      if (!p) {
        strokes[id] = undefined;
        return 0;
      }
      const relative = origin ? { x: p.x - origin.x, y: p.y - origin.y } : p;
      const s = strokes[id];
      const travel = s && !!origin === s.relative ? distance(s.start, relative) / unit : 0;
      if (travel >= minimum) {
        const speed = (travel * 1000) / Math.max(60, now - s.time);
        emit(type, p, 0.23 + 0.19 * speed, cooldown);
      }
      if (!travel || travel >= minimum || now - s.time > 500) {
        strokes[id] = { start: relative, time: now, relative: !!origin };
      }
      return travel;
    };

    let lean = 0;
    if (shoulders) {
      const hips = joints[23] && joints[24] && smooth(joints[23], joints[24], 0.5);
      center = smooth(center, hips ? smooth(shoulders, hips, 0.4) : shoulders, alpha);
      neutral ??= center.x;
      lean = clamp(((center.x - neutral) * aspect) / (unit * 0.72), -1, 1);
      neutral = mix(neutral, center.x, Math.min(0.05, (dt || 0) / 3500));
    } else center = neutral = undefined;
    stroke(0, shoulders, null, 'body', 0.14, 245);

    // Keep the leading hand until the other hand takes over deliberately.
    const a = stroke(1, joints[15], shoulders, 'hand', 0.22, 135);
    const b = stroke(2, joints[16], shoulders, 'hand', 0.22, 135);
    if (!joints[activeHand] || Math.abs(a - b) > 0.11) {
      activeHand =
        !joints[16] || (joints[15] && (a > b || (a === b && joints[15].y < joints[16].y)))
          ? 15
          : 16;
    }
    const pointer = joints[activeHand] || center;
    if (pointer) onMove({ x: pointer.x, y: pointer.y, lean, dancer });

    // Strike on the return from a lift. Losing an ankle disarms the pending step.
    for (const id of [27, 28]) {
      const p = joints[id];
      if (!p) {
        feet[id] = undefined;
        continue;
      }
      const f = (feet[id] ??= { floor: p.y, top: p.y, raised: false });
      if (!f.raised) {
        f.floor = Math.max(p.y, mix(f.floor, p.y, 0.025));
        if (f.floor - p.y > 0.095 * unit) {
          f.raised = true;
          f.time = now;
          f.top = p.y;
        }
      } else {
        f.top = Math.min(f.top, p.y);
        const drop = (p.y - f.top) / unit;
        if (drop >= 0.085 && (p.y >= f.floor - 0.065 * unit || drop > 0.24)) {
          emit('foot', p, 0.28 + 2.3 * drop, 130);
          feet[id] = undefined;
        } else if (now - f.time > 2000) feet[id] = undefined;
      }
    }
  };
}

// Use the torso as the anchor rather than the most active wrist. The two IDs
// refer only to these ephemeral tracks and are not face or person identifiers.
function anchor(pose) {
  if (!pose) return;
  const [l, r] = [pose[11], pose[12]];
  const shoulders = visible(l) && visible(r);
  const hands = [pose[15], pose[16]].filter(visible);
  if (!shoulders && !hands.length) return;
  const pair = shoulders
    ? [l, r]
    : [pose[23], pose[24]].every(visible)
      ? [pose[23], pose[24]]
      : [l, r].filter(visible);
  const pts = pair.length ? pair : hands;
  const mid = smooth(pts[0], pts.at(-1), 0.5);
  return {
    pose,
    x: 1 - mid.x,
    y: mid.y,
    width: shoulders ? Math.abs(l.x - r.x) : 0,
    full: shoulders && visible(pose[27]) && visible(pose[28]),
  };
}

// Accept a single landmark array as before, or the list returned by PoseLandmarker.
export function createMotionTracker({ onMove, onNote, onStatus }) {
  const trackers = [0, 1].map((i) => dancerTracker(i, onMove, onNote));
  const history = [null, null];
  let status, nextStatus, since;
  return (frame, now, aspect = 4 / 3) => {
    const poses = Array.isArray(frame?.[0]) || Array.isArray(frame?.[1]) ? frame : [frame];
    const found = poses
      .slice(0, 2)
      .map(anchor)
      .filter(Boolean)
      .sort((a, b) => a.x - b.x);
    const label =
      found.length === 2
        ? found.some((a) => a.full)
          ? '已识别两人，一人踏步一人挥手'
          : '已识别两人，露出双脚可踏步'
        : !found.length
          ? '请站到镜头前'
          : found[0].full
            ? '已识别全身'
            : '已识别半身，试着挥手';
    if (label !== nextStatus) {
      nextStatus = label;
      since = now;
    }
    if (label !== status && (!status || now - since > 400)) {
      status = label;
      onStatus(label);
    }

    // Compare both assignments. Predict short crossings from recent motion,
    // but keep the last location for a partner briefly hidden behind the other.
    for (let i = 0; i < 2; i++) if (history[i] && now - history[i].time > 1350) history[i] = null;
    const cost = (person, prior) => {
      if (!person) return 0;
      if (!prior) return 0.64;
      const dt = (now - prior.time) / 1000;
      const ahead = Math.min(0.235, dt);
      const dx = (person.x - prior.x - prior.vx * ahead) * aspect;
      const dy = person.y - prior.y - prior.vy * ahead;
      const dw = person.width && prior.width ? Math.abs(person.width - prior.width) : 0;
      return Math.hypot(dx, dy * 0.7) + dw * 0.48 + dt * 0.09;
    };
    const [a, b] = found,
      [l, r] = history;
    const swapped = cost(a, r) + cost(b, l) < cost(a, l) + cost(b, r);
    const assigned = swapped ? [b, a] : [a, b];
    for (let i = 0; i < 2; i++) {
      const person = assigned[i],
        prior = history[i];
      if (person) {
        const { x, y, width } = person;
        let vx = 0,
          vy = 0;
        if (prior) {
          const dt = (now - prior.time) / 1000;
          if (dt > 0 && dt < 0.3) {
            vx = mix(prior.vx, clamp((x - prior.x) / dt, -2, 2), 0.55);
            vy = mix(prior.vy, clamp((y - prior.y) / dt, -2, 2), 0.55);
          }
          if (cost(person, prior) > 0.46) trackers[i](null, now, aspect);
        }
        history[i] = { x, y, width, vx, vy, time: now };
      }
      trackers[i](person?.pose, now, aspect);
    }
  };
}

// The module, WASM runtime and model match the original local build. No remote
// request is made until the caller opts in and the browser grants video access.
const vision = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22-rc.20250304';
const poseModel =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
const cancelled = () => new DOMException('体感已关闭', 'AbortError');

export async function openMotion({ onMove, onNote, onStatus, signal }) {
  if (
    signal?.aborted ||
    document.hidden ||
    document.documentElement.hasAttribute('data-lab-away')
  ) {
    throw cancelled();
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('请在本机或 HTTPS 页面开启相机');
  }
  const video = document.createElement('video');
  video.muted = video.playsInline = true;
  const trackPose = createMotionTracker({ onMove, onNote, onStatus });
  let stream,
    detector,
    frame,
    closed = false,
    cancel;
  const interrupted = new Promise((_, reject) => {
    cancel = reject;
  });
  function releaseStream(target) {
    for (const track of target.getTracks()) {
      track.removeEventListener('ended', interrupt);
      track.stop();
    }
  }
  function stop() {
    if (closed) return;
    closed = true;
    if (frame !== undefined) cancelAnimationFrame(frame);
    signal?.removeEventListener('abort', interrupt);
    window.removeEventListener('ripple:leave', interrupt);
    window.removeEventListener('pagehide', interrupt);
    document.removeEventListener('visibilitychange', onVisibility);
    if (stream) releaseStream(stream);
    video.pause();
    video.srcObject = null;
    detector?.close();
  }
  function interrupt() {
    if (closed) return;
    stop();
    cancel(cancelled());
    onStatus('体感已关闭');
  }
  function onVisibility() {
    if (document.hidden) interrupt();
  }
  signal?.addEventListener('abort', interrupt, { once: true });
  window.addEventListener('ripple:leave', interrupt);
  window.addEventListener('pagehide', interrupt);
  document.addEventListener('visibilitychange', onVisibility);

  // Neither permission prompts nor model construction can be forcibly cancelled.
  // Release resources even if their promises resolve after leaving this panel.
  async function setup() {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: 'user',
        width: { ideal: 640 },
        height: { ideal: 480 },
        frameRate: { ideal: 24 },
      },
    });
    if (closed) return releaseStream(stream);
    for (const track of stream.getTracks()) track.addEventListener('ended', interrupt);
    video.srcObject = stream;
    await video.play();
    if (closed) return;
    onStatus('正在加载体感模型');
    const { FilesetResolver, PoseLandmarker } = await import(vision + '/vision_bundle.mjs');
    if (closed) return;
    const files = await FilesetResolver.forVisionTasks(vision + '/wasm');
    if (closed) return;
    detector = await PoseLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: poseModel, delegate: 'CPU' },
      runningMode: 'VIDEO',
      numPoses: 2,
      outputSegmentationMasks: false,
    });
    if (closed) return detector.close();
    let lastTime = -Infinity,
      lastVideoTime = -1;
    const tick = (now) => {
      if (closed) return;
      if (video.readyState >= 2 && video.currentTime !== lastVideoTime && now - lastTime >= 42) {
        lastTime = now;
        lastVideoTime = video.currentTime;
        let result;
        try {
          result = detector.detectForVideo(video, now);
          trackPose(result.landmarks, now, video.videoWidth / video.videoHeight);
        } catch {
          interrupt();
          return;
        } finally {
          result?.close();
        }
      }
      if (!closed) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
  }
  try {
    await Promise.race([interrupted, setup()]);
    if (closed) throw cancelled();
    return stop;
  } catch (error) {
    if (closed) throw cancelled();
    stop();
    const reasons = {
      NotAllowedError: '未获相机权限',
      NotFoundError: '未找到相机',
      NotReadableError: '相机可能正被占用',
      SecurityError: '浏览器不允许使用相机',
    };
    throw new Error(reasons[error.name] ?? (stream ? '体感模型未能启动' : '无法开启相机'));
  }
}
