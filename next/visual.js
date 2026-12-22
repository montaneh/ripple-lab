// The tide flows across all four notes. The scene's only clock and input are
// supplied by the transport; nothing here starts a second animation loop.
const drawNextBeat = (() => {
  const tau = Math.PI * 2,
    { cos, sin, max, min } = Math;
  const colors = ['#73f2df', '#82cfff', '#c5a6ff', '#ffc381'];
  const sat = (x) => min(1, max(0, x || 0));
  function series(n, seed) {
    const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    return Array.from({ length: n }, () => [next(), next(), next(), next(), next()]);
  }
  const stars = series(245, 168),
    water = series(295, 479),
    motes = series(275, 2225);
  const surfaces = new WeakMap();
  function stops(g, list) {
    for (const [u, c] of list) g.addColorStop(u, c);
    return g;
  }
  function disc(c, x, y, r, s, a = 1) {
    if (!(a > 0 && r > 0)) return;
    c.globalAlpha = sat(a);
    c.fillStyle = s;
    c.beginPath();
    c.arc(x, y, r, 0, tau);
    c.fill();
  }
  function arc(c, x, y, r, s, a, l = 1, b = 0, e = tau) {
    if (!(a > 0 && r > 0)) return;
    c.globalAlpha = sat(a);
    c.strokeStyle = s;
    c.lineWidth = l;
    c.beginPath();
    c.arc(x, y, r, b, e);
    c.stroke();
  }
  function halo(c, x, y, w, h, s, a) {
    const g = stops(c.createRadialGradient(0, 0, 0, 0, 0, 1), [
      [0, s],
      [0.32, s + '8c'],
      [0.64, s + '29'],
      [1, s + '00'],
    ]);
    c.save();
    c.translate(x, y);
    c.scale(w, h);
    disc(c, 0, 0, 1, g, a);
    c.restore();
  }
  function point(c, x, y, r, s, a) {
    disc(c, x, y, r, s, a);
    disc(c, x, y, r * 2.8, s, 0.17 * a);
    disc(c, x, y, r * 5.1, s, 0.052 * a);
  }
  function gradient(c, w) {
    return stops(c.createLinearGradient(0, 0, w, 0), [
      [0, '#00cabf'],
      [0.13, '#4aeed0'],
      [0.28, '#40eaff'],
      [0.4, '#6bbaff'],
      [0.57, '#a193ff'],
      [0.7, '#deb2ff'],
      [0.81, '#f6afa6'],
      [0.91, '#ffca87'],
      [1, '#ff8763'],
    ]);
  }
  function base(c, w, h) {
    c.globalAlpha = 1;
    c.fillStyle = stops(c.createLinearGradient(0, 0, 0, h), [
      [0, '#071421'],
      [0.27, '#0a1b30'],
      [0.58, '#0a192b'],
      [0.89, '#05111f'],
      [1, '#071421'],
    ]);
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 4; i++) {
      const x = ((i + 0.5) * w) / 4;
      halo(c, x, h * 0.39, w * 0.32, h * 0.46, colors[i], 0.081);
      halo(c, x, h * 0.68, w * 0.116, h * 0.34, colors[i], 0.066);
    }
    for (const [x, y, r, u, v] of stars) {
      const size = 0.24 + r * r * 0.71;
      const a = sin(Math.PI * y) * (0.09 + 0.4 * u);
      disc(c, x * w, y * h, size, v < 0.5 ? '#b8def8' : '#ccfcef', a);
    }
    // Fine horizontal reflections in the dark lower half.
    c.strokeStyle = gradient(c, w);
    c.lineWidth = 0.65;
    for (const [x, y, r, u, v] of water) {
      const sx = x * w,
        sy = h * (0.515 + 0.42 * y * y),
        d = (0.003 + r * r * 0.032) * w;
      c.globalAlpha = (1 - y) * (0.024 + 0.054 * v);
      c.beginPath();
      c.moveTo(sx - d, sy);
      c.quadraticCurveTo(sx, sy + (u - 0.5) * 2, sx + d, sy);
      c.stroke();
    }
    c.globalAlpha = 1;
  }
  // Cache the static field at the target resolution. A small repeating grain
  // tile is generated only once per canvas, never while animating the surface.
  function field(c, w, h) {
    const scale = min(2, Math.max(1, c.canvas.width / w));
    let info = surfaces.get(c.canvas);
    if (info && info.w === w && info.h === h && info.scale === scale) return info;
    function layer(w, h) {
      if (typeof document !== 'undefined') {
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        return canvas;
      }
      if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
    }
    const bg = layer(Math.ceil(w * scale), Math.ceil(h * scale));
    if (bg) {
      const d = bg.getContext('2d');
      d.scale(scale, scale);
      base(d, w, h);
      const tile = layer(101, 93),
        noise = tile.getContext('2d');
      noise.fillStyle = '#c7e5ee';
      for (const [x, y, z] of series(5100, 85)) {
        noise.globalAlpha = 0.012 + 0.026 * z;
        noise.fillRect(Math.floor(101 * x), Math.floor(93 * y), 1, 1);
      }
      d.fillStyle = d.createPattern(tile, 'repeat');
      d.fillRect(0, 0, w, h);
    }
    // Keep transient ribbons below desktop retina resolution. The lenses,
    // input feedback and parent's rhythm markers stay at full pixel density.
    const res = min(1.22, scale);
    const veil = layer(Math.ceil(w * res), Math.ceil(h * res));
    const ink = veil?.getContext('2d');
    if (ink) ink.scale(res, res);
    info = { w, h, scale, bg, veil, ink, time: -1 };
    surfaces.set(c.canvas, info);
    return info;
  }

  function silk(c, w, h, t, beat, playing, key, low, reduce) {
    const layers = low ? 16 : w < 520 ? 28 : 40,
      n = Math.ceil(w / 10) + 20;
    const motion = playing && !reduce ? 0.48 : 0;
    const angle = t * 0.48;
    const scale = w < 480 ? 0.71 : 1;
    const paint = gradient(c, w);
    const H = new Float32Array(n + 1),
      T = new Float32Array(n + 1);
    const U = new Float32Array(n + 1);
    for (let i = 0; i <= n; i++) {
      const x = i / n;
      const push = sin(x * 4 * Math.PI);
      const response = key[min(3, Math.floor(4 * x))] * push * push;
      const sway = 0.015 * sin(x * 17 + angle * 1.76) + motion * 0.017 * sin(beat * 1.57 - x * 16);
      H[i] =
        h *
        (0.382 +
          scale *
            (0.063 * sin(x * 10 - 2.5 + sin(angle) * 0.61) +
              0.029 * cos(x * 13.8 - angle * 0.54) +
              sway -
              0.066 * response));
      T[i] =
        h *
        scale *
        (0.084 +
          0.022 * sin(x * 11 + angle) +
          0.015 * sin(x * 20 - 0.5 * angle) +
          0.043 * response);
      U[i] = x * 11.1 - 0.68 + sin(angle * 0.85) * 0.27 + motion * 0.12 * sin(beat * 1.57);
    }
    function path(q, side, points) {
      c.beginPath();
      const delta = 3.9 * q + 0.42 * sin(q * 6 + angle),
        lift = 0.29 * sin(q * 3 + angle * 0.8);
      let y;
      for (let i = 0; i <= n; i++) {
        const x = (i * w) / n;
        if (side === 0)
          y =
            H[i] +
            T[i] *
              (sin(U[i] + delta) +
                0.27 * cos(U[i] * 1.82 - delta * 0.65 + angle * 0.86) +
                lift +
                q * 0.44);
        else
          y =
            H[i] +
            T[i] *
              (0.58 +
                0.65 * cos(U[i] * 1.27 - delta * 0.32 - angle * 0.47) +
                q * 0.67 -
                0.3 * sin(U[i] * 0.62 + q));
        c.lineTo(x, y);
        if (points) points[i] = y;
      }
    }
    const alpha = low ? 0.23 : 1,
      ridge = new Float32Array(n + 1),
      p = new Float32Array(n + 1);
    c.globalCompositeOperation = 'lighter';
    c.strokeStyle = paint;
    for (let side = 0; side < 2; side++) {
      const r = side ? p : ridge;
      const count = side ? (low ? 8 : 14) : layers;
      path(0, side, r);
      for (const [width, a] of [
        [0.18, 0.013],
        [0.114, 0.022],
        [0.065, 0.031],
        [0.034, 0.049],
        [0.016, 0.086],
        [0.007, 0.127],
      ]) {
        c.globalAlpha = a * alpha * (side ? 0.6 : 1);
        c.lineWidth = h * width;
        c.stroke();
      }
      for (let i = count; i >= 0; i--) {
        const f = i / count,
          q = f * f * (2 - f);
        path(q, side);
        const a = i === 0 ? 0.62 : i % 7 === 0 ? 0.2 : 0.078 * (1 - f * 0.74);
        c.globalAlpha = alpha * a * (side ? 0.7 : 1);
        c.lineWidth = i === 0 ? 1.05 : i % 7 === 0 ? 0.83 : 0.62;
        c.stroke();
      }
    }
    // Rippling filaments gather under each approaching finger.
    for (let i = 0; i < 4; i++) {
      const col = colors[i],
        x = ((i + 0.5) * w) / 4;
      const y = ridge[Math.round(((i + 0.5) * n) / 4)];
      const glow = 0.08 + 0.022 * cos(t * 1.28 - i * 1.85) + key[i] * 0.14;
      halo(c, x, y, w * 0.18, h * 0.21, col, alpha * glow);
      halo(c, x, h * 0.66, w * 0.056, h * 0.19, col, alpha * (0.038 + key[i] * 0.26));
    }
    const count = w < 500 ? 151 : motes.length;
    for (let j = 0; j < count; j++) {
      const [pos, u, r, q, v] = motes[j];
      const x = (pos + t * (0.004 + 0.007 * v)) % 1;
      const k = min(n - 1, Math.floor(x * n)),
        s = q < 0.74 ? ridge : p;
      const y = s[k] + (s[k + 1] - s[k]) * (x * n - k) + h * (u - 0.48) * (0.031 + 0.28 * r * r);
      const bright = 0.53 + 0.45 * cos(t * (0.7 + v) + r * 38);
      const size = 0.3 + 0.89 * v * v;
      const shade = colors[Math.floor(x * 4)];
      const intensity = (1 - r * 0.55) * bright * alpha;
      if (j % 17 === 0) point(c, x * w, y, size * 1.42, shade, intensity);
      else disc(c, x * w, y, size, shade, intensity);
    }
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';
  }

  function crystal(c, x, y, r, col, t, f, i) {
    const a = t * 0.58 + i * 2.17;
    c.save();
    c.translate(x, y);
    halo(c, 0, 0, 2.17 * r, 2.09 * r, col, 0.125 + 0.36 * f);
    halo(c, 0, 0.88 * r, 1.62 * r, 0.28 * r, col, 0.128 + 0.15 * f);
    for (let k = 0; k < 3; k++) {
      c.save();
      c.translate(0, r * 0.87);
      c.scale(1, 0.102 + 0.009 * k);
      arc(c, 0, 0, r * (1.15 + k * 0.43 + 0.052 * sin(a + k)), col, 0.22 - 0.055 * k, 1.2);
      c.restore();
    }
    arc(c, 0, 0, r * 1.114, col, 0.24 + 0.23 * f, 0.7);
    arc(c, 0, 0, r * 1.115, col, 0.66, 0.86, a, a + 0.58 + f * 0.6);
    arc(c, 0, 0, r * 1.115, col, 0.56, 0.8, a + 3.21, a + 3.5);
    point(c, cos(a) * r * 1.115, sin(a) * r * 1.115, 1.18, col, 0.93);
    // Clear centre, refracted lower edge and the moving reflection of the silk.
    const lens = stops(c.createRadialGradient(0, -0.08 * r, r * 0.17, 0, 0, r), [
      [0, '#091825'],
      [0.52, '#0c2134'],
      [0.73, col + '51'],
      [0.86, col + 'a6'],
      [0.95, col + '4e'],
      [1, col + 'cf'],
    ]);
    disc(c, 0, 0, r, '#081523', 0.94);
    disc(c, 0, 0, r, lens, 0.9);
    c.save();
    c.beginPath();
    c.arc(0, 0, r * 0.98, 0, tau);
    c.clip();
    halo(c, -r * 0.48, -r * 0.81, r * 0.91, r * 0.54, '#e7fbff', 0.21);
    halo(c, r * 0.25, r * 0.92, r * 0.88, r * 0.5, col, 0.71);
    const glint = stops(c.createLinearGradient(-r, -r, r * 0.5, r * 0.2), [
      [0, '#fcffffd9'],
      [0.48, col + '4a'],
      [0.68, col + '0a'],
      [1, col + '00'],
    ]);
    c.fillStyle = glint;
    c.globalAlpha = 0.68;
    c.beginPath();
    c.moveTo(-r, -r);
    c.lineTo(r, -r);
    c.lineTo(r, -r * 0.69);
    c.bezierCurveTo(r * 0.26, -0.17 * r, -r * 0.61, -0.63 * r, -r, r * 0.3);
    c.fill();
    for (let j = 0; j < 3; j++) {
      c.strokeStyle = col;
      c.lineWidth = 0.75 + j * 0.41;
      c.globalAlpha = 0.18 + 0.1 * j;
      c.beginPath();
      const h = r * (0.69 + j * 0.08);
      c.moveTo(-r, 0.29 * r);
      c.bezierCurveTo(-r * 0.55, h * 1.53, r * 0.67, h, r, 0.11 * r);
      c.stroke();
    }
    if (f > 0) {
      const active = stops(c.createRadialGradient(0, 0, r * 0.1, 0, 0, r), [
        [0, col + '13'],
        [0.6, col + '55'],
        [1, '#f5ffff'],
      ]);
      disc(c, 0, 0, r, active, f);
    }
    c.restore();
    arc(c, 0, 0, r, col, 0.84, 1.18);
    arc(c, 0, 0, r * 0.937, '#f5fffe', 0.69, 1.19, 3.57, 4.58);
    arc(c, 0, 0, r * 0.914, '#f5fffe', 0.61, 0.9, 0.69, 1.64);
    arc(c, 0, 0, r * 0.789, col, 0.49, 0.9, 3.55, 5.39);
    arc(c, 0, 0, r * 0.74, '#ffffff', 0.21, 0.75, 3.75, 4.76);
    const edge = 4.053 + 0.24 * sin(a * 0.81);
    point(c, cos(edge) * r * 0.93, sin(edge) * r * 0.93, 0.036 * r + f * 0.66, '#eafaff', 0.91);
    c.restore();
  }
  return function (c, w, h, s) {
    if (!(w > 0 && h > 0)) return;
    c.save();
    const t = s.reduce ? 0 : s.t || 0,
      beat = s.beat || 0,
      game = !!s.game;
    const keys = [0, 1, 2, 3].map((i) => sat(s.flashes?.[i]));
    const R = min(w * 0.086, h * 0.125),
      Y = h * 0.77;
    const fieldData = field(c, w, h),
      { bg, veil, ink } = fieldData;
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';
    if (bg) c.drawImage(bg, 0, 0, w, h);
    else base(c, w, h);
    if (game) {
      const shade = stops(c.createLinearGradient(0, 0, 0, Y), [
        [0, '#040e1cbb'],
        [1, '#030c1966'],
      ]);
      c.fillStyle = shade;
      c.fillRect(0, 0, w, Y);
    }
    if (ink) {
      const tick = Math.floor(t * (game ? 24 : 30));
      if (
        tick !== fieldData.time ||
        game !== fieldData.game ||
        s.playing !== fieldData.playing ||
        s.reduce !== fieldData.reduce
      ) {
        ink.clearRect(0, 0, w + 1, h + 1);
        silk(ink, w, h, t, beat, s.playing, s.reduce ? [0, 0, 0, 0] : keys, game, !!s.reduce);
        Object.assign(fieldData, { time: tick, game, playing: s.playing, reduce: s.reduce });
      }
      c.globalCompositeOperation = 'lighter';
      c.drawImage(veil, 0, 0, w, h);
      c.globalCompositeOperation = 'source-over';
    } else silk(c, w, h, t, beat, s.playing, keys, game, !!s.reduce);
    if (game) {
      const g = stops(c.createLinearGradient(0, 0, 0, h * 0.9), [
        [0, '#bfe8ff04'],
        [0.21, '#bfe8ff29'],
        [0.81, '#bfe8ff54'],
        [1, '#bfe8ff00'],
      ]);
      c.globalAlpha = 1;
      c.strokeStyle = g;
      c.lineWidth = 0.75;
      for (let i = 1; i <= 3; i++) {
        c.beginPath();
        c.moveTo((w * i) / 4, 0);
        c.lineTo((w * i) / 4, h * 0.9);
        c.stroke();
      }
      for (let i = 0; i < 4; i++) {
        const col = colors[i],
          x = ((i + 0.5) * w) / 4;
        c.fillStyle = stops(c.createLinearGradient(x - R, 0, x + R, 0), [
          [0, col + '00'],
          [0.5, col + '0e'],
          [1, col + '00'],
        ]);
        c.fillRect(x - R, 0, 2 * R, Y);
      }
    }
    if (!s.reduce)
      for (const p of (s.pulses || []).slice(-18)) {
        if (p.age < 0 || p.age >= 1.25 || !colors[p.lane]) continue;
        const col = p.who === 'miss' ? '#e2a4a4' : colors[p.lane],
          x = (w * (p.lane + 0.5)) / 4;
        const a = p.age / 1.25,
          e = 1 - (1 - a) ** 3;
        const strength = (p.who === 'song' ? 0.3 : p.who === 'miss' ? 0.35 : 1) * (1 - a) ** 2;
        const radius = R * (1 + e * (game ? 0.81 : 1.18));
        arc(c, x, Y, radius, col, 0.68 * strength, 1.5);
        arc(c, x, Y, radius * 0.95, col, 0.34 * strength, 0.72);
        if (p.who !== 'song' && p.who !== 'miss') {
          const count = p.who === 'perfect' ? 17 : 9;
          for (let j = 0; j < count; j++) {
            const angle = 3.32 + ((j + 0.3) * 2.87) / count;
            const distance = radius + e * R * (0.29 + 0.49 * sin(j * 1.748 + 5));
            const yy = Y + distance * sin(angle) + R * a * a;
            point(
              c,
              x + distance * cos(angle),
              yy,
              1.05 + 0.44 * sin(j * 7),
              p.who === 'reply' ? '#ffdeb2' : col,
              strength * 0.9,
            );
          }
        }
      }
    for (let i = 0; i < 4; i++) crystal(c, ((i + 0.5) * w) / 4, Y, R, colors[i], t, keys[i], i);
    c.restore();
  };
})();
function paintScene(ctx, w, h, s) {
  drawNextBeat(ctx, w, h, s);
}
