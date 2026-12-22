// The same explorer runs in a browser and in the optional, private Node runner.
// It never reads ratings or a person's performance when learning its own taste.
globalThis.RippleMind = (() => {
  const cap = (v, a = 0, b = 1) => Math.max(a, Math.min(v, b)),
    fmt = (x) => Math.round(x * 10000) / 10000;
  const avg = (v) => v.reduce((s, n) => s + n, 0) / v.length;
  const dist = (a, b) => Math.sqrt(avg(a.map((x, i) => (x - b[i]) ** 2)));
  const hash = (s) => {
    let h = 13;
    for (const c of s) h = (Math.imul(31, h) + c.charCodeAt(0)) & 2147483647;
    return h || 17;
  };
  const rng = (x) => () => (x = (Math.imul(1664525, x) + 1013904223) >>> 0) / 4294967296;
  const dimensions = ['明亮度', '留白', '起伏', '宽度'];
  const count = 16,
    params = ['light', 'space', 'motion', 'grain', 'drift', 'density'];
  const docs = {
    tide: ['潮线', '月下水位', '退潮前', '岸的呼吸'],
    magnet: ['磁北', '偏转的星', '夜航', '看不见的极光'],
    quake: ['深处的脉冲', '地壳的低语', '岩层之间', '远处的裂隙'],
    solar: ['日冕', '光的背面', '远日点', '日面漫游'],
    wind: ['侧风', '风的褶皱', '风停之前', '回旋气流'],
    field: ['拾音', '旷野来信', '藏在远处', '余响之下'],
    local: ['回音室', '熟悉的陌生人', '听觉标本', '另一种回声'],
  };
  function init() {
    return {
      v: 1,
      round: 0,
      taste: [0.5, 0.46, 0.56, 0.41],
      archive: [],
      history: [],
      seen: [],
      sources: {},
      lastCheck: 0,
    };
  }
  const room = () => new Promise((resolve) => setTimeout(resolve, 0));
  function validObs(o) {
    return (
      o &&
      typeof o.id === 'string' &&
      /^[a-z]{2,20}$/.test(o.id) &&
      Array.isArray(o.flux) &&
      o.flux.length === 16 &&
      o.flux.every((n) => Number.isFinite(n) && n >= 0 && n <= 1) &&
      typeof o.when === 'string' &&
      Number.isFinite(Date.parse(o.when)) &&
      ['key', 'summary', 'mapping', 'label'].every(
        (k) => typeof o[k] === 'string' && o[k].length > 0 && o[k].length <= 500,
      )
    );
  }
  // Each 50ms window is measured on audio, not inferred from the synthesis knobs.
  function listen(pair, rate = 8000) {
    const [l, r] = pair;
    if (!l || !r || l.length !== r.length || l.length < rate * 0.5) throw Error('声音片段不完整');
    let e = 0,
      delta = 0,
      side = 0,
      peak = 0;
    const env = [],
      sz = Math.round(rate * 0.05);
    for (let j = 0; j + sz <= l.length; j += sz) {
      let sum = 0;
      for (let i = j; i < j + sz; i++) {
        const a = l[i],
          b = r[i];
        sum += a * a + b * b;
        side += (a - b) ** 2;
        if (i) delta += (a - l[i - 1]) ** 2 + (b - r[i - 1]) ** 2;
        peak = Math.max(peak, Math.abs(a), Math.abs(b));
      }
      e += sum;
      env.push(Math.sqrt(sum / (sz * 2)));
    }
    const rms = Math.sqrt(e / (l.length * 2));
    if (!Number.isFinite(e) || !Number.isFinite(peak) || rms < 0.0003 || peak > 1.04) return null;
    const mean = avg(env),
      sorted = env.slice().sort((a, b) => a - b);
    const diff = avg(env.slice(1).map((x, i) => Math.abs(x - env[i]))) / mean;
    const v = [
      cap(Math.log2(1 + (Math.sqrt(delta / e) * rate) / (2 * Math.PI * 120)) / 3.6),
      cap(1 - sorted[Math.floor(sorted.length * 0.25)] / mean),
      cap(diff * 1.42),
      cap(Math.sqrt(side / e) * 1.2),
    ];
    return { v: v.map(fmt), rms: fmt(rms), peak: fmt(peak) };
  }
  function profile(ob) {
    const f = ob.flux,
      mean = avg(f),
      jump = avg(f.slice(1).map((x, i) => Math.abs(x - f[i])));
    return [mean, cap(jump * 2.5), Math.max(...f) - Math.min(...f), f[15] - f[0]];
  }
  function seedFor(m, o, i) {
    const sr = hash(o.id + '|' + o.key + '|' + m.round + '|' + i),
      rand = rng(sr);
    const [mean, rough, span, slope] = profile(o);
    let base = [mean, 1 - rough, rough, span, 0.5 + slope * 0.45, rough * 0.55 + mean * 0.45];
    // Grow some descendants from earlier discoveries, but always leave the
    // other families free to surprise the agent.
    const parent =
      i % 4 === 3 && m.archive.length ? m.archive[Math.floor(rand() * m.archive.length)].p : null;
    const p = { seed: sr, flux: o.flux.slice() };
    params.forEach((k, j) => {
      let x = parent?.[k] ?? base[j],
        wide = i % 4 === 0 ? 0.8 : 0.49;
      p[k] = fmt(
        cap(
          x * (1 - wide) + ((rand() + ((i + j * 3) % 4)) / 4) * wide + (rand() - 0.5) * 0.37,
          0.03,
          0.97,
        ),
      );
    });
    if (i % 4 === 1) {
      p.space = fmt(0.62 + rand() * 0.35);
      p.density = fmt(0.14 + rand() * 0.26);
    }
    if (i % 4 === 2) {
      p.motion = fmt(0.64 + rand() * 0.33);
      p.density = fmt(0.55 + rand() * 0.4);
    }
    return p;
  }
  function direction(a, b) {
    const d = b.map((x, i) => x - a[i]),
      k = d.reduce((best, x, i) => (Math.abs(x) > Math.abs(d[best]) ? i : best), 0);
    return [k, d[k]];
  }
  function description(lesson) {
    const { o, p, ear, other, prev } = lesson;
    const titles = docs[o.id] || docs.field;
    const [k, d] = direction(other.v, ear);
    const contrast = [
      ['音色暗一点，像隔着水听', '音色更亮，轻轻一拨就透出来'],
      ['前一个音还没散，下一个就接住了它', '音与音之间空出了一点时间，刚好够你接一句'],
      ['起伏更轻，适合慢慢跟着哼', '轻重更分明，脚尖能跟着打拍子'],
      ['声音聚在中间，像只在对你一个人弹', '声音往两边散开，中间还放得下另一件乐器'],
    ][k][d >= 0 ? 1 : 0];
    const invitation = [
      '在低处轻点两次，第三次试着往高处滑。我会沿着你的方向接一句。',
      '到第 8 秒，试着从左往右划过光带。停手，听听我会往哪儿走。',
      '挑一句你喜欢的节奏，用三个落点还给我。然后把最后一拍空出来。',
      '把两个音拉到两端，再让它们在中间相遇。我会带着刚才的节奏回来。',
    ][k];
    const why =
      '我选的这版，' +
      contrast +
      '。' +
      (prev
        ? '和上回相比，' + dimensions[direction(prev, ear)[0]] + '变化最大。'
        : '换到第 ' + other.i + ' 版听听，你会选哪一个？');
    return {
      title: titles[p.seed % titles.length] + ' · ' + ['薄暮', '悬浮', '跃迁', '折光'][k],
      why,
      invitation,
    };
  }
  // Select a research direction by uncertainty, learning progress, and time
  // since the last visit. Ignore sources that just failed for this run.
  function priorities(m, sources) {
    const value = (s) => {
      const t = m.sources[s.id];
      if (!t) return 10 + (hash(s.id + '|' + m.round) % 97) / 100;
      return 1 / Math.sqrt(t.visits) + Math.min(2, (m.round - t.last) * 0.28) + t.progress * 1.6;
    };
    return [...sources].sort((a, b) => value(b) - value(a));
  }
  async function study(state, o, { yieldUI = false, progress = () => {}, time = Date.now() } = {}) {
    if (!validObs(o)) throw Error('观测不完整，已跳过');
    if (state.seen.includes(o.key)) return { state, reason: 'same' };
    const m = JSON.parse(JSON.stringify(state)),
      candidates = [],
      t = m.taste;
    const [mean, rough, span] = profile(o);
    const target = [
      0.25 + 0.56 * mean,
      0.22 + (1 - rough) * 0.5,
      0.18 + 0.69 * rough,
      0.25 + span * 0.5,
    ];
    const archive = m.archive,
      history = m.history;
    for (let i = 0; i < count; i++) {
      const p = seedFor(m, o, i);
      const audio = RippleInstrument.render(p, 8000, true);
      const stats = listen(audio);
      if (stats) {
        const { v } = stats;
        const novelty = archive.length ? Math.min(...archive.map((s) => dist(v, s.v))) : 0.25;
        const closeness = 1 - dist(t, v),
          world = 1 - dist(v, target);
        // A little room, a little tension, a trace of the observation.
        const balance = 1 - Math.abs(v[1] - 0.44) * 0.43 - Math.abs(v[2] - 0.53) * 0.3;
        const quality = 0.43 * closeness + 0.29 * world + 0.28 * balance;
        const separation = history.length
          ? Math.min(...history.slice(0, 6).map((h) => dist(h.ear, v)))
          : 0.14;
        const score =
          quality + 0.145 * cap(novelty / 0.24) - 0.105 * cap((0.061 - separation) / 0.061);
        candidates.push({ p, v, i: i + 1, quality, novelty, score, stats });
      }
      progress(i + 1, count);
      if (yieldUI && i % 2 === 1) await room();
    }
    if (candidates.length < 2) throw Error('可用的声音不足，保留原作');
    candidates.sort((a, b) => b.score - a.score);
    const best = candidates[0];
    const alt = candidates.slice(1).sort((a, b) => dist(b.v, best.v) - dist(a.v, best.v))[0];
    // Store representatives from multiple acoustic regions. Future generations
    // can inherit their genes even if they never became an invitation.
    for (const c of candidates) {
      const cell = c.v.map((x) => Math.min(3, Math.floor(4 * x))).join('');
      const slot = archive.findIndex((a) => a.cell === cell);
      const item = { cell, v: c.v, p: c.p, q: fmt(c.quality) };
      if (slot < 0) archive.push(item);
      else if (archive[slot].q < c.quality) archive[slot] = item;
    }
    if (archive.length > 64) archive.splice(0, archive.length - 64);
    const old = m.sources[o.id],
      error = dist(target, best.v);
    m.round++;
    m.lastCheck = time;
    m.sources[o.id] = {
      visits: (old?.visits || 0) + 1,
      last: m.round,
      error: fmt(error),
      progress: fmt(
        0.65 * (old?.progress || 0) + 0.35 * Math.max(0, (old?.error ?? error) - error),
      ),
    };
    m.seen = [o.key, ...m.seen].slice(0, 160);
    // Only accepted work changes the long-lived preferences. No votes here.
    const prev = history[0]?.ear || null;
    const tooClose =
      history.slice(0, 6).some((s) => dist(s.ear, best.v) < (history.length < 2 ? 0.039 : 0.054)) ||
      history.some((s) => s.o.id === o.id && dist(s.o.flux, o.flux) < 0.006);
    if (tooClose || best.quality < 0.57) return { state: m, reason: 'quiet', tried: count };
    m.taste = t.map((x, i) => fmt(0.84 * x + 0.16 * best.v[i]));
    const piece = {
      v: 1,
      n: m.round,
      o,
      p: best.p,
      ear: best.v,
      choice: best.i,
      other: { p: alt.p, v: alt.v, i: alt.i },
      before: t,
      after: m.taste,
      prev,
      created: time,
    };
    m.history = [piece, ...history].slice(0, 32);
    return { state: m, piece, tried: count };
  }
  async function explore(
    state,
    {
      sources = RippleWorld.sources,
      observe = RippleWorld.observe,
      signal = () => {},
      yieldUI = false,
    } = {},
  ) {
    const failed = [];
    let repeated = 0;
    for (const src of priorities(state, sources)) {
      signal('source', src.label);
      let o;
      try {
        o = await observe(src.id, state.seen);
        if (!validObs(o) || o.id !== src.id) throw Error('无效的观测');
      } catch (e) {
        failed.push(src.label);
        continue;
      }
      if (state.seen.includes(o.key)) {
        repeated++;
        continue;
      }
      const result = await study(state, o, {
        yieldUI,
        progress: (i, total) => signal('experiment', i, total),
      });
      return { ...result, failed };
    }
    return { state, reason: repeated ? 'same' : 'unavailable', failed };
  }
  return {
    count,
    init,
    hash,
    validObs,
    listen,
    description,
    study,
    explore,
    priorities,
    params,
    dimensions,
    dist,
    profile,
  };
})();
