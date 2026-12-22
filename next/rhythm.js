// Four-lane hand chart. Tick positions are sixteenth notes at 100 BPM.
// Song time is the only clock: paused animation and hit tests stay in sync.
function makeRhythm(take = []) {
  const tick = 0.15,
    count = 24 * 16;
  const near = 0.085,
    windowSec = 0.165,
    approach = 1.65,
    eps = 1e-8;
  const colors = ['#73f2df', '#82cfff', '#c5a6ff', '#ffc381'];
  const clamp01 = (v) => Math.max(0, Math.min(1, v));
  const patterns = [
    // The four-bar glass motif, in the order played by the opening phrase.
    [[0, 3, 6, 10], '0323'],
    [[0, 3, 6, 10], '1203'],
    [[0, 3, 6, 10], '3210'],
    [[0, 3, 6, 8], '1323'],
    // Settle on the kick; the little offbeat pairs predict the chorus.
    [[0, 4, 8, 12], '0123'],
    [[0, 4, 8, 12, 14], '32101'],
    [[0, 4, 6, 8, 12], '12321'],
    [[0, 4, 8, 10, 12], '01210'],
    // Bring back the motif and play an extra answer.
    [[0, 3, 6, 10, 12], '03232'],
    [[0, 3, 6, 10, 12, 14], '120321'],
    [[0, 3, 6, 10, 12], '32101'],
    [[0, 3, 6, 8, 12], '13230'],
    // Half time. Leave the last beat empty for the intake of breath.
    [[0, 8, 12], '013'],
    [[0, 6, 10], '320'],
    [[0, 4, 8, 12], '0123'],
    [[0, 4, 6, 8], '3210'],
    // Answer the bass with pairs on adjacent pads.
    [[0, 2, 4, 8, 12, 14], '012310'],
    [[0, 4, 6, 8, 12], '12321'],
    [[0, 2, 4, 8, 10, 12], '012321'],
    [[0, 4, 8, 10, 12, 14], '123210'],
    // Reprise, with room to hear the cutoff.
    [[0, 3, 6, 10, 12, 14], '032321'],
    [[0, 3, 6, 10, 12], '12032'],
    [[0, 3, 6, 10, 12, 14], '321012'],
    [[0, 3, 6, 8], '1323'],
  ];

  // Give the player's timing and pad choices priority. Retain a single
  // playable line from dense chords, then fill remaining gaps from the song.
  const fingers = Array.from({ length: count }, () => []);
  const density = new Uint8Array(24);
  for (const e of take || []) {
    if (
      !e ||
      !Number.isFinite(e.t) ||
      e.t < 0 ||
      e.t >= count * tick ||
      !Number.isInteger(e.lane) ||
      e.lane < 0 ||
      e.lane > 3
    )
      continue;
    const i = Math.min(count - 1, Math.round(e.t / tick));
    if (!fingers[i].length) density[i >> 4]++;
    if (!fingers[i].includes(e.lane)) fingers[i].push(e.lane);
  }
  const grid = new Array(count);
  const fits = (i, lane) => {
    if (grid[i] || grid[i - 1] || grid[i + 1]) return false;
    // No leaps across the full width in a single eighth note.
    for (const n of [grid[i - 2], grid[i + 2]]) {
      if (n && Math.abs(n.lane - lane) === 3) return false;
    }
    return true;
  };
  let last = -10,
    prevLane = -1;
  fingers.forEach((options, i) => {
    if (!options.length || (density[i >> 4] > 6 && i - last < 3)) return;
    const lane =
      options.find((l) => l !== prevLane && fits(i, l)) ?? options.find((l) => fits(i, l));
    if (lane === undefined) return;
    grid[i] = { t: (i * 15) / 100, lane, custom: true };
    last = i;
    prevLane = lane;
  });
  patterns.forEach(([steps, lanes], bar) => {
    const offset = bar * 16;
    let used = grid.slice(offset, offset + 16).filter(Boolean).length;
    for (let j = 0; j < steps.length && used < Math.max(steps.length, 5); j++) {
      const i = offset + steps[j],
        lane = Number(lanes[j]);
      if (fits(i, lane)) {
        grid[i] = { t: (i * 15) / 100, lane, custom: false };
        used++;
      }
    }
  });
  const chart = grid.filter(Boolean);
  const state = new Uint8Array(chart.length);
  const statsNow = {
    score: 0,
    combo: 0,
    best: 0,
    perfect: 0,
    good: 0,
    miss: 0,
    total: chart.length,
    custom: chart.filter((n) => n.custom).length,
  };
  let first = 0,
    missed = [];
  function expire(time) {
    while (first < chart.length) {
      if (state[first]) {
        first++;
        continue;
      }
      if (time <= chart[first].t + windowSec + eps) break;
      state[first] = 2;
      missed.push(chart[first++]);
      statsNow.miss++;
      statsNow.combo = 0;
    }
  }
  function advance(time) {
    if (Number.isFinite(time)) expire(time);
    const changes = missed;
    missed = [];
    return changes;
  }
  function hit(lane, time) {
    const empty = { grade: 'empty', lane };
    if (!Number.isInteger(lane) || lane < 0 || lane > 3 || !Number.isFinite(time)) return empty;
    expire(time);
    let best = -1,
      gap = windowSec + eps;
    for (let i = first; i < chart.length && chart[i].t <= time + windowSec + eps; i++) {
      const n = chart[i],
        err = Math.abs(n.t - time);
      if (state[i] || n.lane !== lane || err > gap) continue;
      best = i;
      gap = err;
    }
    if (best < 0) return empty;
    const note = chart[best],
      grade = gap <= near + eps ? 'perfect' : 'good';
    state[best] = 1;
    statsNow[grade]++;
    statsNow.score += grade === 'perfect' ? 100 : 60;
    statsNow.combo++;
    statsNow.best = Math.max(statsNow.best, statsNow.combo);
    return { ...note, grade, offset: time - note.t };
  }

  // The approach ring shrinks to the actual pad, even on tall phone layouts.
  function ring(ctx, x, y, radius, shade, weight) {
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.lineWidth = weight;
    ctx.strokeStyle = shade;
    ctx.stroke();
  }
  function bead(ctx, x, y, r, tint, custom) {
    ctx.save();
    ctx.translate(x, y);
    const halo = ctx.createRadialGradient(0, 0, 0, 0, 0, 2.45 * r);
    halo.addColorStop(0, tint + 'cf');
    halo.addColorStop(0.43, tint + '58');
    halo.addColorStop(1, tint + '00');
    ctx.fillStyle = halo;
    ctx.fillRect(-2.5 * r, -2.5 * r, 5 * r, 5 * r);
    const tail = ctx.createLinearGradient(0, -4.6 * r, 0, -0.7 * r);
    tail.addColorStop(0, tint + '00');
    tail.addColorStop(0.75, tint + '96');
    tail.addColorStop(1, '#f3ffff');
    ctx.fillStyle = tail;
    ctx.beginPath();
    ctx.moveTo(-0.08 * r, -4.6 * r);
    ctx.quadraticCurveTo(-0.1 * r, -2 * r, -0.39 * r, -r);
    ctx.lineTo(0.39 * r, -r);
    ctx.quadraticCurveTo(0.1 * r, -2 * r, 0.08 * r, -4.6 * r);
    ctx.fill();

    // The widest point of the bead, not the tail, crosses the player's tap.
    const globe = ctx.createRadialGradient(
      0.32 * r,
      0.36 * r,
      0.02 * r,
      0.12 * r,
      0.12 * r,
      1.48 * r,
    );
    globe.addColorStop(0, '#f6ffff');
    globe.addColorStop(0.29, tint);
    globe.addColorStop(0.7, tint + 'ce');
    globe.addColorStop(1, '#faffff');
    ctx.fillStyle = globe;
    ctx.strokeStyle = '#e8ffffed';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(0, -1.93 * r);
    ctx.bezierCurveTo(0.25 * r, -1.17 * r, r, -0.84 * r, r, 0);
    ctx.bezierCurveTo(r, 1.31 * r, -r, 1.31 * r, -r, 0);
    ctx.bezierCurveTo(-r, -0.84 * r, -0.25 * r, -1.17 * r, 0, -1.93 * r);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#ffffffee';
    ctx.lineWidth = Math.max(1.3, 0.13 * r);
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.68, 3.25, 4.08);
    ctx.stroke();
    if (custom) {
      ctx.beginPath();
      ctx.moveTo(0, -0.58 * r);
      ctx.lineTo(0.4 * r, 0);
      ctx.lineTo(0, 0.58 * r);
      ctx.lineTo(-0.4 * r, 0);
      ctx.closePath();
      ctx.fillStyle = '#0d3147';
      ctx.fill();
      ctx.strokeStyle = '#ffffffee';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    ctx.restore();
  }
  function draw(ctx, w, h, time) {
    if (!(w > 0 && h > 0) || !Number.isFinite(time)) return;
    const padY = 0.77 * h,
      radius = Math.min(w * 0.086, h * 0.125),
      r = Math.min(radius * 0.345, 17);
    ctx.save();
    ctx.lineCap = 'round';
    for (let i = first; i < chart.length; i++) {
      const { lane, t, custom } = chart[i],
        remaining = t - time;
      if (remaining > approach) break;
      if (state[i] || remaining < -windowSec) continue;
      const x = ((lane + 0.5) * w) / 4,
        y = padY - ((padY - r) * remaining) / approach;
      const color = colors[lane];
      if (remaining < 0.42) {
        const q = clamp01(remaining / 0.42);
        ctx.globalAlpha = (1 - q) * clamp01(1 + remaining / windowSec);
        ring(ctx, x, padY, radius * (1.04 + 0.41 * q), color, 1.7 + (1 - q) * 1.6);
        ring(ctx, x, padY, radius * (1.08 + 0.61 * q), color + '63', 1.1);
      }
      ctx.globalAlpha = clamp01((approach - remaining) / 0.11) * clamp01(1 + remaining / windowSec);
      bead(ctx, x, y, r, color, custom);
    }
    ctx.restore();
  }
  return { chart, advance, hit, draw, stats: () => ({ ...statsNow }) };
}
