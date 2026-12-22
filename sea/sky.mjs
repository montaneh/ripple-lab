// Canvas fallback. Cache the distant landscape, animate the nearer layers separately.
const tau = Math.PI * 2;
const inks = ['#56ffe2', '#ff944b', '#bc90ff', '#4ebaff', '#ff74b0', '#d9ff5b'];
const { sin, cos, exp, min, max, sqrt } = Math;
const bounded = (x, a, b) => max(a, min(b, x));
function tint(g, stops) {
  stops.forEach(([k, c]) => g.addColorStop(k, c));
  return g;
}
function glow(c, x, y, w, h, color, alpha) {
  c.save();
  c.translate(x, y);
  c.scale(w, h);
  c.globalAlpha *= alpha;
  c.fillStyle = tint(c.createRadialGradient(0, 0, 0, 0, 0, 1), [
    [0, color],
    [0.36, color + '65'],
    [1, color + '00'],
  ]);
  c.fillRect(-1, -1, 2, 2);
  c.restore();
}
function ring(c, x, y, r, h, color, a, width = 1) {
  c.globalAlpha = a;
  c.strokeStyle = color;
  c.lineWidth = width;
  c.beginPath();
  c.ellipse(x, y, r, h, 0, 0, tau);
  c.stroke();
}
function rng() {
  let i = 633177;
  return () => (i = (Math.imul(i, 1664525) + 1013904223) >>> 0) / 4294967296;
}

function landscape(c, w, h) {
  const rnd = rng(),
    horizon = 0.56 * h,
    x = w / 2,
    y = h * 0.445;
  const r = min(0.095 * h, 0.174 * w);
  c.fillStyle = tint(c.createLinearGradient(0, 0, 0, horizon), [
    [0, '#020715'],
    [0.46, '#091833'],
    [0.82, '#103753'],
    [1, '#44697b'],
  ]);
  c.fillRect(-0.12 * w, -0.12 * h, 1.24 * w, 0.7 * h);
  c.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 210; i++) {
    const u = rnd() * 1.2 - 0.1;
    const v = 0.36 - 0.14 * cos(u * 6.7 + 1.8) + 0.17 * (rnd() - 0.5);
    const a = 0.018 + rnd() * 0.045;
    glow(
      c,
      w * u,
      h * v,
      (0.02 + rnd() * 0.14) * w,
      (0.02 + rnd() * 0.09) * h,
      u < 0.5 ? '#40cccc' : '#cf6ec6',
      a,
    );
  }
  for (let i = 0; i < Math.min(3500, w * h * 0.0026); i++) {
    const u = rnd() * w * 1.2 - w * 0.1,
      v = rnd() * horizon;
    const s = 0.45 + 1.23 * rnd() ** 7;
    c.globalAlpha = 0.15 + 0.65 * rnd();
    c.fillStyle = rnd() > 0.4 ? '#bfe9ff' : '#ffdec0';
    c.fillRect(u, v, s, s);
    if (s > 1.42) glow(c, u, v, 5, 5, c.fillStyle, 0.38);
  }
  c.globalCompositeOperation = 'source-over';
  c.globalAlpha = 1;
  for (let j = 0; j < 3; j++) {
    c.fillStyle = ['#183855ab', '#102843bf', '#081b32d9'][j];
    c.beginPath();
    c.moveTo(-w * 0.12, horizon);
    for (let u = -0.12; u < 1.14; u += 0.0025) {
      const v =
        Math.abs(u - 0.5) *
        (0.22 - 0.045 * j) *
        (0.92 + 0.42 * sin(19 * u + 2 * j) + 0.22 * cos(44 * u + j) + 0.08 * sin(172 * u));
      c.lineTo(u * w, horizon - h * (0.008 + v + rnd() * 0.004));
    }
    c.lineTo(w * 1.14, horizon);
    c.fill();
  }
  c.globalCompositeOperation = 'lighter';
  glow(c, x, y, r * 4.9, r * 4.6, '#e5693d', 0.46);
  glow(c, x, y, r * 2.5, r * 2.6, '#ff8339', 0.56);
  glow(c, x, horizon, r * 5, r * 0.5, '#ff7833', 0.85);
  glow(c, x, horizon, r * 3, r * 0.12, '#ffd16d', 0.75);
  c.globalCompositeOperation = 'source-over';
  c.fillStyle = tint(c.createLinearGradient(0, horizon, 0, h), [
    [0, '#314d5d'],
    [0.12, '#143247'],
    [0.45, '#081c31'],
    [1, '#020614'],
  ]);
  c.fillRect(-w * 0.12, horizon, w * 1.24, h * 0.56);
  glow(c, x, horizon, r * 2, h * 0.56, '#ec661c', 0.75);
  glow(c, x, horizon, r * 0.74, h * 0.37, '#ffac50', 0.95);
  glow(c, w * 0.15, horizon, w * 0.26, h * 0.4, '#00c5ce', 0.29);
  glow(c, w * 0.85, horizon, w * 0.24, h * 0.45, '#d460ac', 0.24);
  // Short strokes recede toward the horizon. Break up the reflection with dark ripples.
  for (let i = 0; i < Math.min(24000, w * h * 0.022); i++) {
    const z = rnd() ** 1.6;
    const u = i % 3 ? rnd() * 1.23 - 0.115 : 0.5 + (((rnd() - 0.5) * r) / w) * (1.4 + z);
    const side = (Math.abs(u - 0.5) * w) / r;
    const warm = exp((-side * side) / (0.21 + 0.26 * z));
    const len = (2 + z * 31) * (0.33 + rnd() * 1.7);
    const dark = rnd() < 0.55;
    c.globalAlpha = (0.13 + rnd() ** 2 * 0.65) * (1 - 0.85 * z);
    c.fillStyle = dark
      ? '#06182b'
      : rnd() < warm
        ? rnd() > 0.37
          ? '#ffbe5d'
          : '#fff4bd'
        : u < 0.5
          ? '#266780'
          : '#64485c';
    c.fillRect(u * w - len / 2, horizon + z * h * 0.55, len, 0.38 + z * 1.9);
  }
  c.globalAlpha = 1;
}

function disc(c, x, y, r, t, pulse, sway) {
  c.save();
  c.translate(x, y);
  const R = r * (1 + pulse * 0.015 + sway * 0.035);
  glow(c, 0, 0, R * 1.48, R * 1.48, '#ffad4a', 0.92);
  c.save();
  c.beginPath();
  c.arc(0, 0, R, 0, tau);
  c.clip();
  c.fillStyle = tint(
    c.createRadialGradient(-R * 0.17, -R * 0.18, 0.05 * R, -R * 0.17, -R * 0.18, 1.23 * R),
    [
      [0, '#783332'],
      [0.65, '#ad4733'],
      [0.715, '#ea6731'],
      [0.785, '#ffdb82'],
      [1, '#ff9e2d'],
    ],
  );
  c.fillRect(-R, -R, R * 2, R * 2);
  for (let i = -18; i <= 18; i++) {
    const v = (i + 0.27 * sin(i + t * 0.5)) / 18;
    c.fillStyle = '#ffdb85';
    c.globalAlpha = 0.18 + 0.22 * (0.5 + 0.5 * sin(i + t * 0.25));
    c.fillRect(-R, v * R, 2 * R, 0.7 + 1.6 * (0.5 + 0.5 * v));
  }
  c.restore();
  ring(c, 0, 0, R, R, '#fff3be', 1, 1.7);
  for (const f of [1.12, 1.46, 1.53])
    ring(c, 0, 0, f * R, f * R, '#ffce79', f === 1.12 ? 0.72 : 0.32, 0.8);
  c.strokeStyle = '#ffcd7d';
  c.lineWidth = 1;
  c.globalAlpha = 0.87;
  c.beginPath();
  for (let j = 0; j <= 180; j++) {
    const a = (j * tau) / 180;
    const rad =
      R *
      (1.226 +
        0.05 * cos(3 * a + t * 0.56) +
        (0.028 + 0.034 * pulse + 0.04 * sway) * sin(8 * a - t * 0.72));
    c.lineTo(rad * cos(a), rad * sin(a));
  }
  c.stroke();
  c.globalAlpha = 0.69;
  c.beginPath();
  for (let i = 0; i < 168; i++) {
    const a = (i * tau) / 168;
    const v =
      1.46 +
      (0.055 + pulse * 0.125 + sway * 0.18) *
        (0.6 + 0.4 * sin(i * 16 + t * 2)) *
        (0.55 + 0.45 * cos(a * 7 + t));
    c.moveTo(R * 1.46 * cos(a), R * 1.46 * sin(a));
    c.lineTo(R * v * cos(a), R * v * sin(a));
  }
  c.stroke();
  c.globalAlpha = 1;
  for (const k of [1.46, -1.12]) {
    const a = (t * 0.32) / k;
    glow(c, R * k * cos(a), R * k * sin(a), 6, 6, '#ffeab6', 1);
  }
  c.restore();
}

function silk(c, w, h, t, pulse, roll, side) {
  c.save();
  if (side === 1) {
    c.translate(w, 0);
    c.scale(-1, 1);
  }
  const g = tint(c.createLinearGradient(0, 0, w * 0.43, 0), [
    [0, side === 1 ? '#ad7bfc' : '#4887fb'],
    [0.59, side === 1 ? '#ff8c70' : '#27eacf'],
    [0.84, side === 1 ? '#ffc08c94' : '#81ffeba6'],
    [1, '#ffedaf00'],
  ]);
  c.strokeStyle = g;
  for (let i = 0; i < 36; i++) {
    const u = i / 35,
      a = t * 0.43 + u * 2.8 + side * 1.39;
    const k = sin(a) * 0.042;
    c.globalAlpha =
      (i === 0 || i === 35 ? 0.5 : 0.1 + 0.09 * cos(u * 9 + t)) * (0.78 + pulse * 0.2);
    c.lineWidth = i === 0 || i === 35 ? 1.4 : 0.78;
    c.beginPath();
    c.moveTo(-w * 0.18, h * (0.45 + 0.25 * sin(a)));
    const v = 0.37 + 0.069 * cos(a) + 0.02 * roll,
      slope = 0.091 - 0.132 * u + k;
    c.bezierCurveTo(
      0.06 * w,
      h * (0.06 + 0.26 * u + k),
      0.152 * w,
      h * (v + slope),
      0.23 * w,
      h * v,
    );
    c.bezierCurveTo(
      0.308 * w,
      h * (v - slope),
      0.31 * w,
      h * (0.55 + 0.055 * cos(a)),
      0.44 * w,
      h * (0.544 + 0.012 * u),
    );
    c.stroke();
  }
  c.restore();
}

function gesture(c, w, h, e, quiet) {
  const foot = e.type === 'foot',
    body = e.type === 'body';
  const x = w * e.x,
    y = h * (foot ? bounded(e.y, 0.64, 0.81) : e.y);
  const k = e.power,
    a = e.age,
    strength = (1 - a / 2) ** 2;
  const r =
    min(w, h) *
    (0.012 + sqrt(a) * (0.54 + k) * (foot ? 0.17 : body ? 0.22 : 0.074) * (quiet ? 0.46 : 1));
  const color = inks[e.who] || inks[0];
  c.save();
  c.globalAlpha = strength;
  glow(c, x, y, r * 0.9 + 16, foot ? r * 0.24 + 8 : r * 0.9 + 16, color, 0.38 + 0.27 * k);
  if (body || foot) {
    for (const f of [1, 0.87, 0.69]) {
      ring(
        c,
        x,
        y,
        r * f,
        r * f * (foot ? 0.22 : 1),
        color,
        strength * (f === 1 ? 0.92 : 0.38),
        f === 1 ? 2 : 1,
      );
    }
  }
  const count = body ? 112 : 46;
  c.fillStyle = color;
  for (let j = 0; j < count; j++) {
    const angle = j * 2.39996 + a * 0.54;
    const u = 0.5 + 0.5 * cos(88.2 * j + e.x * 69);
    const len = r * (body ? 0.94 + u * 0.1 : u);
    const size = (1 + k) * (1 + u);
    const v = foot
      ? sin(angle) * len * 0.19 - max(0, a * (0.32 + k) * u - a * a * 1.72) * 0.36 * h
      : sin(angle) * len - a * 13;
    c.globalAlpha = strength * (0.32 + 0.64 * u);
    c.beginPath();
    c.arc(x + cos(angle) * len, y + v, 0.48 * size, 0, tau);
    c.fill();
  }
  c.restore();
}

// Lift a water ring to the beginning of the recorded hand stroke, then ride
// the stroke itself. Hermite interpolation preserves turns without sharp joints.
function launch(c, w, h, e, quiet) {
  const { path, foot, whoFoot, whoHand, hue, energy, form } = e.launch;
  if (!path?.length || !foot) return;
  const start = [foot[0] * w, foot[1] * h];
  const points = path.map(([x, y]) => [w * x, h * y]);
  const colorFoot = inks[whoFoot] || inks[0],
    colorHand = inks[whoHand] || inks[1];
  const channel = (k) =>
    Math.round(210 + 45 * cos(tau * (hue - k / 3)))
      .toString(16)
      .padStart(2, '0');
  const spark = '#' + channel(0) + channel(1) + channel(2);
  const a = e.age,
    t = bounded(a / (2.62 - energy * 0.42), 0, 1);
  const fade = min(1, (3.5 - a) / 1.13);
  const unit = min(w, h) * (0.72 + 0.42 * energy),
    pulse = quiet ? 0.24 : 1;
  function at(u) {
    if (u < 0.3) {
      const v = u / 0.3,
        z = v * v * (3 - 2 * v);
      return [
        start[0] + (points[0][0] - start[0]) * z,
        start[1] + (points[0][1] - start[1]) * z - 4 * v * (1 - v) * unit * 0.052 * pulse,
      ];
    }
    const j = bounded((u - 0.3) / 0.7, 0, 1) * (points.length - 1),
      i = Math.floor(j),
      p = j - i;
    const A = points[max(0, i - 1)],
      B = points[i],
      C = points[i + 1] || B,
      D = points[i + 2] || C;
    const axis = (k) =>
      B[k] +
      (C[k] - B[k]) * p * p * (3 - 2 * p) +
      ((C[k] - A[k]) * (1 - p) - (D[k] - B[k]) * p) * p * (1 - p) * 0.5;
    return [axis(0), axis(1)];
  }
  c.save();
  const rr = unit * (0.025 + sqrt(a) * 0.172);
  for (const k of [1, 0.83, 0.62]) {
    ring(c, ...start, rr * k, rr * k * 0.195, colorFoot, exp(-1.8 * a) * k, 1.6);
  }
  // Three threads tie both players' colors to a single luminous wake.
  const [x, y] = at(t);
  const tail = bounded((a - 1.82) / 1.66, 0, t);
  const flight = [];
  for (let i = 0; i <= 72; i++) flight.push(at(tail + ((t - tail) * i) / 72));
  const colors = [colorFoot, spark, colorHand];
  for (let j = -1; j <= 1; j++) {
    c.strokeStyle = colors[j + 1];
    c.globalAlpha = fade * (j ? 0.5 : 0.81);
    c.lineWidth = j ? 1 : 1.55;
    c.beginPath();
    for (let i = 0; i < flight.length; i++) {
      const [px, py] = flight[i];
      const d = j * unit * 0.011 * sin((Math.PI * i) / 72);
      const k = i * (0.15 + form * 0.28) - a * 5 * pulse;
      c.lineTo(px + d * cos(k), py + d * sin(k));
    }
    c.stroke();
  }
  // Tilt the ripples from horizontal water fronts into upright aerial hoops.
  for (let j = 0; j < 4; j++) {
    const v = t - j * 0.048;
    if (v < tail) break;
    const [px, py] = at(v),
      lift = bounded(v * 3.6, 0, 1);
    const r = unit * (0.017 + 0.046 * lift + 0.033 * max(0, a - 2.25)) * (1 - 0.165 * j);
    c.save();
    c.translate(px, py);
    c.rotate(lift * (form - 0.5) * 1.76);
    ring(
      c,
      0,
      0,
      r,
      r * (0.2 + 0.57 * lift),
      j % 2 ? colorFoot : colorHand,
      fade * (0.96 - 0.22 * j),
      1.75,
    );
    ring(c, 0, 0, r * 1.1, r * (0.22 + 0.63 * lift), spark, fade * (0.52 - 0.12 * j), 0.8);
    c.restore();
  }
  for (let i = 0; i < 96; i++) {
    const n = i / 96,
      d = unit * (0.004 + 0.031 * form) * sin(n * Math.PI);
    const p = flight[Math.floor(72 * n)];
    const arc = 2.4 * i + a * pulse * 1.3;
    c.fillStyle = colors[i % 3];
    c.globalAlpha = fade * (0.21 + 0.72 * (0.5 + 0.5 * cos(arc)));
    c.beginPath();
    c.arc(p[0] + cos(arc) * d, p[1] + sin(arc) * d, 0.6 + 1.2 * (0.5 + 0.5 * cos(i * 43)), 0, tau);
    c.fill();
  }
  c.globalAlpha = fade;
  glow(c, x, y, unit * 0.12, unit * 0.12, colorHand, 0.54);
  glow(c, x, y, unit * 0.039, unit * 0.039, spark, 0.92);
  c.restore();
}

export function createSky(canvas) {
  const c = canvas.getContext('2d', { alpha: false });
  const base = document.createElement('canvas');
  const rnd = rng();
  const motes = Array.from({ length: 190 }, () => [rnd(), rnd(), rnd(), rnd()]);
  const streaks = Array.from({ length: 370 }, () => [rnd(), rnd(), rnd(), rnd()]);
  let width,
    height,
    dpr,
    vignette,
    last,
    clock = 0,
    travel = 0,
    dx = 0,
    dy = 0,
    roll = 0;
  function render(s) {
    const w = canvas.clientWidth || 1,
      h = canvas.clientHeight || 1;
    const ratio = min(window.devicePixelRatio || 1, 1.65, sqrt(1760000 / (w * h)));
    if (width !== w || height !== h || dpr !== ratio) {
      width = w;
      height = h;
      dpr = ratio;
      canvas.width = Math.ceil(w * ratio);
      canvas.height = Math.ceil(h * ratio);
      c.setTransform(ratio, 0, 0, ratio, 0, 0);
      base.width = Math.ceil(canvas.width * 1.16);
      base.height = Math.ceil(canvas.height * 1.16);
      const bg = base.getContext('2d', { alpha: false });
      bg.setTransform(ratio, 0, 0, ratio, 0.08 * w * ratio, 0.08 * h * ratio);
      landscape(bg, w, h);
      vignette = tint(c.createLinearGradient(0, 0, 0, h), [
        [0, '#020819e9'],
        [0.19, '#01091450'],
        [0.33, '#01091400'],
        [0.69, '#01091400'],
        [0.89, '#020818aa'],
        [1, '#010614f6'],
      ]);
    }
    const dt = bounded(s.t - (last ?? s.t), 0, 0.1);
    last = s.t;
    const calm = s.reduce ? 0.09 : 1;
    const ease = 1 - exp(-4.5 * dt);
    const pulse = s.playing ? exp(-4.2 * (s.beat % 1)) * calm : 0;
    const events = s.events || [];
    let sway = 0,
      step = 0;
    for (const e of events) {
      if (e.type === 'body') sway = max(sway, e.power * exp(-e.age * 2) * calm);
      if (e.type === 'foot') step = max(step, e.power * exp(-e.age * 3) * calm);
    }
    clock += dt * calm;
    travel = (travel + dt * calm * (0.022 + s.walk * 0.16 + step * 0.14)) % 2;
    roll += (s.lean * calm - roll) * ease;
    dx += ((0.5 - s.x) * calm - dx) * ease;
    dy += ((0.5 - s.y) * calm - dy) * ease;
    const x = w * (dx * 0.054 - roll * 0.021),
      y = h * (dy * 0.066 + step * 0.008);
    const r = min(0.095 * h, 0.174 * w);
    c.save();
    c.translate(w * 0.5 + x, h * 0.56 + y);
    c.rotate(-roll * 0.02 * min(1, h / w));
    c.translate(-w * 0.5, -h * 0.56);
    c.drawImage(base, -0.08 * w, -0.08 * h, base.width / ratio, base.height / ratio);
    c.globalCompositeOperation = 'lighter';
    for (const side of [-1, 1]) {
      c.save();
      c.translate(x * 0.86, y * 0.61);
      silk(c, w, h, clock, pulse, roll, side);
      c.restore();
    }
    c.globalCompositeOperation = 'source-over';
    disc(c, w * 0.5, h * 0.445, r, clock, pulse, sway);
    c.globalCompositeOperation = 'lighter';
    for (const [a, b, k, v] of streaks) {
      const z = ((a + travel * 0.5) % 1) ** 1.55;
      const warm = k < 0.57;
      const xx = warm ? w * 0.5 + (b - 0.5) * r * (0.64 + z * 1.21) : w * b;
      const speed = 0.5 + 0.5 * sin(clock * 3 + v * 27);
      c.fillStyle = warm ? '#ffc257' : b < 0.5 ? '#45caef' : '#ff7485';
      c.globalAlpha = (1 - z) * speed ** 2 * (0.24 + 0.49 * v + 0.13 * pulse);
      c.fillRect(
        xx + r * 0.042 * cos(clock * 1.4 + k * 17),
        h * (0.56 + z * 0.414),
        1 + v * (9 + z * 22),
        0.55 + z * 1.5,
      );
    }
    for (const [a, b, k, v] of motes) {
      const z = (k + travel) % 1;
      const xx =
        (a - 0.5) * w * (0.9 + 0.69 * z) + w * 0.5 + z * (x * 2 + 19 * cos(clock * 0.41 + v * 46));
      const yy =
        (b - 0.5) * h * (0.64 + 0.42 * z) +
        h * 0.46 +
        z * (y * 2 + 14 * sin(clock * 0.54 + v * 41));
      const size = 0.48 + v * z * 2.82;
      c.globalAlpha = sin(z * Math.PI) * (0.54 + 0.4 * cos(v * 46 + clock * 2));
      c.fillStyle = v < 0.5 ? '#f9ce93' : '#81f6f1';
      c.fillRect(xx, yy, size, size);
      if (v * z > 0.42) glow(c, xx, yy, 7, 7, c.fillStyle, 0.65);
    }
    c.restore();
    c.save();
    c.globalCompositeOperation = 'lighter';
    for (const e of events.slice(-28)) if (e.age >= 0 && e.age < 2) gesture(c, w, h, e, s.reduce);
    for (const e of events.filter((e) => e.launch && e.age >= 0 && e.age < 3.5).slice(-6))
      launch(c, w, h, e, s.reduce);
    c.restore();
    c.fillStyle = vignette;
    c.fillRect(0, 0, w, h);
  }
  function dispose() {
    base.width = base.height = 0;
    vignette = null;
    width = height = 0;
  }
  return { render, dispose };
}
