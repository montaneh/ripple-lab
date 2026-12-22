// A small online transition model. Only aggregate counts survive between pieces.
// Keep every actual decision in the score so replays never reroll an answer.
const Partner = (() => {
  const bar = 2.4;
  const round = (x) => Math.round(x * 1000) / 1000;
  const clamp = (x) => Math.max(0, Math.min(1, x));
  function rng(seed) {
    let s = seed | 0;
    return () => {
      s = (Math.imul(1664525, s) + 1013904223) | 0;
      return (s >>> 0) / 4294967296;
    };
  }
  function pick(a, r) {
    let x = r() * a.reduce((sum, v) => sum + v, 0);
    for (let i = 0; i < a.length; i++) if ((x -= a[i]) < 0) return i;
    return a.length - 1;
  }
  function fresh() {
    return {
      n: 0,
      transitions: Array.from({ length: 21 }, () => [0, 0, 0, 0]),
      gaps: [0, 0, 0, 0, 0, 0],
      likes: [0, 0, 0, 0],
      passes: [0, 0, 0, 0],
    };
  }
  function context(a) {
    const x = a.at(-1),
      y = a.at(-2);
    return [0, ...(x ? [1 + x.lane] : []), ...(y ? [5 + y.lane * 4 + x.lane] : [])];
  }
  function learn(m, history, n) {
    const gap = n.t - history.at(-1)?.t,
      related = gap >= 0 && gap < bar;
    for (const row of context(related ? history : [])) {
      const v = m.transitions[row];
      for (let i = 0; i < 4; i++) v[i] = v[i] * 0.982 + (i === n.lane ? 1 : 0);
    }
    if (related && gap > 0.08) {
      m.gaps = m.gaps.map(
        (v, i) => v * 0.97 + (i === Math.min(5, Math.round(gap / 0.15) - 1) ? 1 : 0),
      );
    }
    m.n++;
  }
  function predict(m, history, r, breakAway = false) {
    const weights = [1, 1, 1, 1];
    for (const row of context(history)) {
      const counts = m.transitions[row],
        sum = counts.reduce((a, b) => a + b, 0);
      const weight = row === 0 ? 2 : row <= 4 ? 9 : 22;
      counts.forEach((v, i) => (weights[i] += (weight * v) / (sum + 3)));
    }
    if (breakAway)
      return pick(
        weights.map((v, i) => (i === history.at(-1)?.lane ? 0.12 : 1) / v),
        r,
      );
    return pick(weights, r);
  }
  function favor(m, tone, yes) {
    (yes ? m.likes : m.passes)[tone]++;
  }
  // Reward favorites while giving unfamiliar timbres a chance to surface.
  function choose(m, r, except = -1) {
    return pick(
      m.likes.map((v, i) =>
        i === except ? 0 : 0.1 + ((v + 1) / (v + m.passes[i] + 2)) ** 2 * 5 + Math.min(3, v * 0.4),
      ),
      r,
    );
  }
  function answer(m, history, entry, variant, curiosity, seed) {
    if (variant === 'off' || entry.t + bar > 57.58) return [];
    const t = round(entry.t + bar);
    if (variant === 'echo') return [{ ...entry, t, reply: true }];
    const r = rng(seed),
      path = [...history, entry],
      novel = r() < curiosity;
    const n = {
      t,
      lane: predict(m, path, r, novel),
      tone: novel ? choose(m, r, entry.tone) : entry.tone,
      spark: clamp(0.55 * entry.spark + 0.45 * r()),
      reply: true,
      shift: novel ? 1 : 0,
      power: 0.68 + entry.power * 0.29,
      morph: novel ? r() : entry.morph,
    };
    const out = [n];
    if (novel && r() < 0.55 && t < 57.22)
      out.push({
        ...n,
        t: round(t + 0.3),
        lane: predict(m, [...path, n], r),
        power: 0.56,
        shift: 0,
      });
    return out;
  }
  function phrase(m, start, seed, tone, spark, curiosity, history = [], accents = null) {
    const r = rng(seed),
      out = [],
      path = history.slice(-2);
    const weights = m.gaps.map((v, i) => [0.3, 4, 1.9, 3, 0.25, 0.8][i] + v * 1.9);
    for (let tick = 0; tick < 15 && out.length < 8; ) {
      const accent = accents?.[tick] ?? 0.5;
      const t = round(start + tick * 0.15);
      if (t >= 57.6) break;
      const lane = predict(m, path, r, r() < curiosity);
      const n = {
        t,
        lane,
        tone,
        reply: true,
        lead: true,
        shift: out.length && r() < 0.24 ? 1 : 0,
        morph: clamp(0.54 * ((seed % 997) / 997) + 0.3 * accent + 0.16 * curiosity),
        power: clamp(0.54 + 0.35 * accent + r() * 0.15),
        spark: clamp(0.6 * spark + 0.26 * r() + 0.14 * accent),
      };
      out.push(n);
      path.push(n);
      if (accents) {
        do {
          tick++;
        } while (tick < 15 && accents[tick] < 0.48 && tick % 6 !== 0);
      } else tick += pick(weights, r) + 1;
    }
    return out;
  }
  function arrange(notes, seed) {
    if (!notes.length) return [];
    const r = rng(seed),
      ordered = notes.slice().sort((a, b) => a.t - b.t);
    const human = ordered.filter((n) => !n.reply),
      other = ordered.filter((n) => n.reply);
    // Keep up to one attack per sixteenth. Retain microtiming within each bar.
    function phrases(list) {
      const groups = new Map();
      for (const n of list) {
        const key = Math.floor((n.t + 0.00001) / bar),
          tick = Math.min(15, Math.round((n.t - key * bar) / 0.15));
        if (!groups.has(key)) groups.set(key, new Map());
        const g = groups.get(key);
        if (!g.has(tick)) g.set(tick, { ...n, t: round(n.t - key * bar) });
      }
      return [...groups.values()].map((g) => [...g.values()].slice(0, 10));
    }
    const a = phrases(human.length ? human : other),
      b = phrases(other.length ? other : human);
    const out = [];
    for (let k = 0; k < 24; k++) {
      const section = Math.floor(k / 4),
        q = k % 4,
        call = q % 2 === 0;
      const set = call ? a : b;
      const group = set[k === 0 || k === 20 ? 0 : Math.floor(k / 2) % set.length];
      const mirror = (!call && !other.length) || k === 6 || k === 15 || k === 19;
      const thin = section === 3 || k === 23;
      for (const [i, n] of group.entries()) {
        if (thin && i % 2) continue;
        const e = {
          ...n,
          t: round(k * bar + n.t),
          lane: mirror ? 3 - n.lane : n.lane,
          reply: call ? n.reply : true,
          shift: section === 3 ? -1 : section === 4 && i % 3 === 2 ? 1 : n.shift || 0,
          power: clamp((n.power ?? 0.85) * (thin ? 0.78 : 1)),
          spark: clamp(n.spark + (r() - 0.5) * 0.09),
        };
        if (k === 23 && n.t > 1.28) continue;
        out.push(e);
        if ([2, 4].includes(section) && i === 0 && n.t < 1.5)
          out.push({
            ...e,
            reply: true,
            lane: (e.lane + 2) % 4,
            power: 0.5,
            shift: -1,
            t: round(e.t + 0.15),
          });
      }
    }
    out.push({ ...ordered[0], lane: 0, t: 57.6, power: 0.8, shift: -1 });
    return out.sort((a, b) => a.t - b.t);
  }
  // Fold an audio excerpt into a 16-step envelope and a rough brightness proxy.
  // Only derived synthesis parameters and generated notes enter the piece.
  function listen(samples, rate) {
    const size = Math.min(samples.length, Math.round(rate * 30));
    let energy = 0,
      change = 0,
      start = 0;
    while (start < size && Math.abs(samples[start]) < 0.005) start++;
    if (size - start < rate * 0.15) throw Error('声音太短或太轻，请换一段有声音的录音');
    const span = Math.min(size - start, Math.round(rate * bar)),
      profile = Array(16).fill(0);
    for (let j = start; j < size; j++) {
      const x = samples[j],
        i = Math.floor((((j - start) % span) * 16) / span);
      profile[i] += x * x;
      energy += x * x;
      change += Math.abs(x - (samples[j - 1] || 0));
    }
    const max = Math.max(...profile);
    if (energy < 0.000001 * (size - start)) throw Error('没听清，请试一段更响的声音');
    return {
      accents: profile.map((v) => Math.sqrt(v / max)),
      spark: clamp((change / Math.sqrt((size - start) * energy)) * 2.5),
    };
  }
  return { fresh, learn, predict, rng, choose, favor, answer, phrase, arrange, listen };
})();
