// Project two folded sheets of light into a single, transparent sound field.
globalThis.RippleVisual = (() => {
  'use strict';
  const scenes = new WeakMap();
  const { sin, cos, PI, sqrt, abs, exp, floor, min, max } = Math;
  const TAU = 2 * PI;
  const unit = (x) => max(0, min(1, x || 0));
  const palettes = [
    ['#437eff', '#1ddee1', '#62ffbc', '#defaff', '#6787ff', '#ba6bff', '#ff936c'],
    ['#ab55ff', '#6171ff', '#44dfff', '#adffeb', '#25fcb6', '#1aa8ff', '#9684ff'],
    ['#25aeff', '#45efff', '#9175ff', '#ffab89', '#f9d5ff', '#33d9ea', '#6dffca'],
    ['#a044ff', '#ff9b6d', '#e7d7ff', '#3acaff', '#29ffb7', '#61c8ff', '#6d62ff'],
  ];

  function makeScene(w, h, seed) {
    let bits = (seed ^ 0x65219706) >>> 0;
    const random = () => {
      bits = (Math.imul(1664525, bits) + 1013904223) >>> 0;
      return bits / 4294967296;
    };
    const small = w < 620;
    const phase = Array.from({ length: 12 }, () => TAU * random());
    const palette = palettes[floor(random() * palettes.length)];
    const particles = Array.from({ length: small ? 245 : 530 }, () => ({
      x: random(),
      y: random(),
      z: random(),
      a: TAU * random(),
      c: palette[floor(7 * random())],
    }));
    const columns = min(192, max(104, Math.ceil(w / 6.5)));
    const rows = small ? 52 : 78;
    return {
      w,
      h,
      seed,
      phase,
      palette,
      particles,
      columns,
      rows,
      geometry: new Float32Array(columns * 12),
      xy: new Float32Array(columns * rows * 2),
      spectrum: new Float32Array(16),
      last: -Infinity,
    };
  }

  // A normalized radial falloff. Use it for both the distant nebula and
  // close-up sparks without adding a blur pass over the entire canvas.
  function glow(c, x, y, rx, ry, color, opacity) {
    c.save();
    c.translate(x, y);
    c.scale(rx, ry);
    const g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, color);
    g.addColorStop(0.34, color + '71');
    g.addColorStop(0.7, color + '16');
    g.addColorStop(1, color + '00');
    c.globalAlpha = opacity;
    c.fillStyle = g;
    c.fillRect(-1, -1, 2, 2);
    c.restore();
  }

  function spark(c, x, y, r, color, opacity) {
    glow(c, x, y, 8 * r, 8 * r, color, opacity * 0.35);
    c.fillStyle = '#f2ffff';
    c.globalAlpha = opacity;
    c.beginPath();
    c.arc(x, y, r, 0, TAU);
    c.fill();
    c.fillRect(x - 4 * r, y - 0.24, 8 * r, 0.48);
    c.fillRect(x - 0.24, y - 3 * r, 0.48, 6 * r);
  }

  function space(c, s, t, light, energy) {
    const { w, h, particles, palette, phase } = s;
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';
    c.fillStyle = '#060c1b';
    c.fillRect(0, 0, w, h);
    c.globalCompositeOperation = 'lighter';
    glow(
      c,
      0.32 * w,
      h * (0.52 + 0.08 * sin(t * 0.6)),
      w * 0.55,
      h * 0.72,
      '#187a96',
      0.19 + 0.1 * light,
    );
    glow(
      c,
      0.72 * w,
      h * (0.49 + 0.09 * cos(t * 0.4)),
      w * 0.5,
      h * 0.75,
      '#443387',
      0.24 + energy * 0.1,
    );
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      const x = p.x * w + 7 * p.z * cos(t * 0.33 + p.a);
      const y = p.y * h + 9 * p.z * sin(t * 0.54 + p.a);
      const r = 0.4 + 1.27 * p.z ** 4;
      const alpha = (0.19 + 0.26 * p.z + 0.14 * sin(t + p.a)) * (0.75 + light * 0.4);
      if (i < 18) {
        const size = 4 + p.z * 11;
        glow(c, x, y, size, size, p.c, alpha * 0.17);
      } else if (i < 25) {
        spark(c, x, y, r * 0.91, p.c, alpha * 0.87);
      } else {
        c.globalAlpha = alpha;
        c.fillStyle = i % 3 === 0 ? palette[3] : p.c;
        c.fillRect(x, y, r, r);
      }
    }
    glow(
      c,
      w * (0.5 + 0.2 * sin(t * 0.28 + phase[2])),
      h * 0.49,
      0.35 * w,
      0.42 * h,
      palette[2],
      0.055 + 0.065 * energy,
    );
  }

  function sample(spectrum, u) {
    const f = u * 15,
      k = min(14, floor(f));
    const a = f - k;
    return spectrum[k] + (spectrum[k + 1] - spectrum[k]) * a * a * (3 - 2 * a);
  }

  // At each position along the wave, build the local axes of a rotating
  // cross section. Quadratic curl folds light back over the silk at its rim.
  function shape(s, layer, t, drift, energy, touches) {
    const { w, h, phase: p, columns, geometry: geo, spectrum } = s;
    const sign = layer ? -1 : 1;
    const yaw = p[layer] + t * sign * 0.74;
    const swell = 1.03 + 0.28 * sin(p[3 + layer]) + 0.16 * drift;
    const turns = 1.54 + 0.43 * cos(p[7 + layer]) + 0.26 * drift;
    const reach = min(h * 0.94, w * 0.36);
    for (let i = 0; i < columns; i++) {
      const u = i / (columns - 1),
        a = TAU * u,
        f = sample(spectrum, u);
      const mask = 0.21 + 0.79 * sqrt(sin(PI * u));
      const bend = a * swell + p[4] + t * 0.44;
      const crease = a * 2.3 + yaw;
      const twist = a * turns + yaw + 0.81 * sin(1.7 * a + p[5] + t * 0.37);
      const depth = sin(twist),
        tilt = cos(twist);
      const wave = sign * (0.152 + 0.054 * drift) * sin(bend) + 0.045 * sin(crease);
      let x = w * (1.13 * u - 0.065) + reach * mask * 0.077 * sin(crease + p[9]);
      let y = h * (0.506 + mask * (wave + 0.058 * (f - 0.36) * cos(bend) + (layer ? 0.04 : -0.02)));
      let radius =
        mask *
        (layer ? 0.165 : 0.232) *
        (1 + 0.15 * cos(crease) + energy * 0.16 + 0.33 * (f - 0.34));
      for (const hit of touches) {
        const dx = (x - hit.x) / h,
          dy = (y - hit.y) / h;
        const d = sqrt(dx * dx + dy * dy);
        const pull = hit.force * exp(-d * d * 5);
        y += pull * h * (0.082 * cos(d * 17 - hit.age * 8) - 0.39 * dy);
        x -= pull * h * dx * 0.27;
        radius *= 1 + 0.25 * pull;
      }
      const j = i * 12;
      geo[j] = x;
      geo[j + 1] = y;
      geo[j + 2] = radius * reach * (depth * 0.84 + 0.26 * cos(bend));
      geo[j + 3] = radius * h * tilt;
      geo[j + 4] = radius * reach * 0.37 * cos(crease + yaw);
      geo[j + 5] = radius * h * (depth * 0.54 + 0.16 * cos(crease));
      geo[j + 6] = radius * reach * 0.26 * sin(crease - bend);
      geo[j + 7] = radius * h * 0.29 * sin(crease + p[11]);
      geo[j + 8] = mask * h * (0.009 + f * 0.014) * sin(a * 4.3 - t + p[6]);
      geo[j + 9] = mask * h * (0.009 + f * 0.014) * cos(a * 4.3 - t + p[6]);
      geo[j + 10] = depth;
      geo[j + 11] = f;
    }
  }

  function silk(c, s, layer, t, light, drift, energy, touches) {
    const { w, h, columns, rows, geometry: geo, xy, palette, particles } = s;
    const count = layer ? floor(rows * 0.62) : rows;
    const gain = (0.96 + light * 0.86 + energy * 0.36) * (layer ? 0.52 : 1);
    const gradient = c.createLinearGradient(0, 0, w, 0);
    gradient.addColorStop(0, '#17306a00');
    for (let i = 0; i < 7; i++) {
      const color = palette[layer ? 6 - i : i];
      gradient.addColorStop(0.074 + 0.142 * i, i === 0 || i === 6 ? color + '6b' : color);
    }
    gradient.addColorStop(1, '#18276300');
    shape(s, layer, t, drift, energy, touches);
    for (let i = 8; i < columns - 4; i += Math.ceil(columns / 8)) {
      const j = 12 * i;
      const focus = abs(geo[j + 10]);
      glow(
        c,
        geo[j],
        geo[j + 1],
        min(w * 0.21, h * 0.46),
        h * (0.22 + 0.09 * (1 - focus)),
        palette[floor((i / columns) * 7)],
        gain * (0.052 + 0.093 * focus ** 6 + 0.06 * geo[j + 11]),
      );
    }
    c.strokeStyle = gradient;
    // Rows are closer together towards the edges, creating caustics where
    // the viewing direction grazes the surface without painting an outline.
    for (let row = 0; row < count; row++) {
      const r = (row / (count - 1)) * 2 - 1;
      const v = 0.6 * r + 0.4 * sin(r * PI * 0.5),
        v2 = v * v - 0.3,
        v3 = v * v * v;
      const a = cos(v * 4.3),
        b = sin(v * 4.3);
      const base = 2 * row * columns;
      c.beginPath();
      for (let i = 0; i < columns; i++) {
        const j = 12 * i,
          k = base + 2 * i;
        const x = geo[j] + geo[j + 2] * v + geo[j + 4] * v2 + geo[j + 6] * v3;
        const dy =
          geo[j + 1] -
          h * 0.5 +
          geo[j + 3] * v +
          geo[j + 5] * v2 +
          geo[j + 7] * v3 +
          a * geo[j + 8] +
          b * geo[j + 9];
        const y = h * 0.5 + dy / sqrt(sqrt(1 + (dy / (h * 0.42)) ** 4));
        xy[k] = x;
        xy[k + 1] = y;
        c.lineTo(x, y);
      }
      c.lineWidth = row % 13 === 0 ? 1 : 0.69;
      c.globalAlpha = gain * (row % 13 === 0 ? 0.266 : 0.166 + 0.054 * cos(row * 0.63));
      c.stroke();
      if (row % 14 === 0) {
        c.lineWidth = 7;
        c.globalAlpha = gain * 0.032;
        c.stroke();
      }
    }

    // Tiny pools of reflected light move along, rather than across, the folds.
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      const u = (p.x + t * (0.023 + 0.027 * p.z)) % 1;
      const j = min(columns - 2, floor(u * (columns - 1)));
      const row = floor(p.y * count);
      const k = 2 * (row * columns + j),
        f = u * (columns - 1) - j;
      const z = (row / (count - 1) - 0.5) * geo[12 * j + 10] + 0.5;
      const spread = p.z < 0.26 ? 1.2 : 3 + 18 * p.z * p.z;
      const x = xy[k] + (xy[k + 2] - xy[k]) * f + spread * cos(p.a + t * 0.54);
      const y = xy[k + 1] + (xy[k + 3] - xy[k + 1]) * f + spread * sin(p.a + t * 0.42);
      const radius = 0.49 + 0.95 * z + 0.55 * p.z;
      const alpha = min(1, gain * (0.25 + 0.4 * z + 0.23 * cos(t * 2 + p.a)) * sin(PI * u));
      if (i < 11 && !layer) spark(c, x, y, radius, p.c, alpha);
      else {
        c.fillStyle = i % 3 ? p.c : '#efffff';
        c.globalAlpha = alpha;
        c.fillRect(x, y, radius, radius);
      }
    }
  }

  function ripple(c, s, hit, reduced) {
    const { x, y, age, force } = hit;
    const size = min(s.w, s.h);
    const r = size * (0.026 + 0.42 * (1 - exp(-age * 2)));
    const color = s.palette[min(6, floor((x / s.w) * 7))];
    glow(c, x, y, size * 0.37, size * 0.37, color, 0.45 * force);
    spark(c, x, y, 1 + 3.8 * force, color, min(1, force * 2));
    if (reduced) return;
    for (let i = 0; i < 3; i++) {
      c.beginPath();
      c.arc(x, y, r * (1 - i * 0.084), 0, TAU);
      c.lineWidth = [1, 3.5, 0.52][i];
      c.strokeStyle = i ? color : '#d1fff5';
      c.globalAlpha = force * [0.78, 0.14, 0.5][i];
      c.stroke();
    }
    for (let i = 0; i < 18; i++) {
      const a = i * 2.4 + hit.x;
      const spread = r * (0.54 + 0.74 * s.particles[i].z);
      c.globalAlpha = force;
      c.fillStyle = i % 3 ? color : '#faf3d9';
      c.fillRect(x + cos(a) * spread, y + sin(a) * spread, 1.5, 1.5);
    }
  }

  function draw(canvas, state) {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (!w || !h) return;
    const seed = state.seed || 1,
      time = state.time || 0;
    // Bound overdraw on high-density phones and on very wide desktop panels.
    const dpr = min(globalThis.devicePixelRatio || 1, 1.6, sqrt(760000 / (w * h)));
    const width = Math.round(w * dpr),
      height = Math.round(h * dpr);
    let s = scenes.get(canvas);
    if (
      !s ||
      s.w !== w ||
      s.h !== h ||
      s.seed !== seed ||
      canvas.width !== width ||
      canvas.height !== height
    ) {
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      s = makeScene(w, h, seed);
      scenes.set(canvas, s);
    }
    const c = canvas.getContext('2d');
    const reduced = !!state.reduced,
      playing = !!state.playing;
    const light = unit(state.light ?? 0.55),
      drift = unit(state.drift ?? 0.5);
    const energy = unit(state.energy);
    const touches = [];
    for (const p of (state.points || []).slice(-8)) {
      if (p.age < 0 || p.age > 1.8) continue;
      touches.push({
        x: w * unit(p.x),
        y: h * unit(p.y),
        age: p.age,
        force: (0.35 + 0.65 * unit(p.power)) * exp(-2.25 * p.age),
      });
    }
    const elapsed = time - s.last;
    const limit = reduced ? 1 / 12 : playing || touches.length ? 1 / 45 : 1 / 25;
    if (
      light === s.light &&
      drift === s.drift &&
      touches.length === s.hits &&
      reduced === s.reduced &&
      playing === s.playing
    ) {
      if (elapsed > 0 && elapsed < limit) return;
      if (
        reduced &&
        !playing &&
        !touches.length &&
        energy === s.energy &&
        s.spectrum.every((v, i) => abs(v - unit(state.flux?.[i])) < 0.001)
      )
        return;
    }
    s.last = time;
    s.light = light;
    s.drift = drift;
    s.hits = touches.length;
    s.reduced = reduced;
    s.playing = playing;
    s.energy = energy;
    const blend = elapsed > 0 ? 1 - exp(-elapsed * 13) : 1;
    for (let i = 0; i < 16; i++) s.spectrum[i] += blend * (unit(state.flux?.[i]) - s.spectrum[i]);
    const t = reduced ? 0 : time * 0.34 + 0.75 * sin(unit(state.phase) * TAU);
    c.save();
    c.setTransform(width / w, 0, 0, height / h, 0, 0);
    space(c, s, t, light, energy);
    silk(c, s, 1, t, light, drift, energy, touches);
    silk(c, s, 0, t, light, drift, energy, touches);
    for (const hit of touches) ripple(c, s, hit, reduced);
    c.restore();
  }
  return { draw };
})();
