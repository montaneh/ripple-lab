globalThis.RippleCodec = (() => {
  const rate = 32000,
    duration = 19.2;
  const base = 'https://montaneh.github.io/ripple-lab/agent/';
  const numbers = (items, n) =>
    Array.isArray(items) &&
    items.length === n &&
    items.every((x) => typeof x === 'number' && x >= 0 && x <= 1);
  function check(piece) {
    if (!piece || !piece.other?.p || !piece.p) return false;
    const { v, n, o, p, ear, other, choice, before, after, prev, created } = piece;
    const validSound = (s) =>
      Number.isInteger(s.seed) &&
      s.seed > 0 &&
      s.seed <= 2147483647 &&
      numbers(
        RippleMind.params.map((k) => s[k]),
        6,
      ) &&
      numbers(s.flux, 16) &&
      s.flux.every((x, i) => x === o.flux[i]);
    return (
      v === 1 &&
      Number.isSafeInteger(n) &&
      n >= 1 &&
      n <= 1e7 &&
      RippleMind.validObs(o) &&
      validSound(p) &&
      validSound(other.p) &&
      [ear, other.v, before, after, ...(prev === null ? [] : [prev])].every((a) => numbers(a, 4)) &&
      choice !== other.i &&
      [choice, other.i].every((v) => Number.isInteger(v) && v > 0 && v <= RippleMind.count) &&
      Number.isSafeInteger(created) &&
      created > 0 &&
      created < 1e14
    );
  }
  function pack(piece) {
    if (!check(piece)) throw Error('作品数据不完整');
    const { n, o, p, ear, other, choice, before, after, prev, created } = piece;
    const ps = (p) => [p.seed, ...RippleMind.params.map((k) => p[k])];
    // Only the public observation and this arrangement, never play history or local audio.
    const data = [
      1,
      n,
      [o.id, o.when, o.summary, o.mapping, o.label, o.flux, o.key],
      ps(p),
      ear,
      choice,
      ps(other.p),
      other.v,
      other.i,
      before,
      after,
      prev,
      created,
    ];
    return btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(data))))
      .replaceAll('+', '-')
      .replaceAll('/', '_')
      .replace(/=+$/, '');
  }
  function unpack(token) {
    if (!token || token.length > 6000 || !/^[a-zA-Z0-9_-]+$/.test(token)) throw Error('无效的邀请');
    const s = atob(token.replaceAll('-', '+').replaceAll('_', '/'));
    const [
      v,
      n,
      [id, when, summary, mapping, label, flux, key],
      a,
      ear,
      choice,
      b,
      bv,
      i,
      before,
      after,
      prev,
      created,
    ] = JSON.parse(new TextDecoder().decode(Uint8Array.from(s, (c) => c.charCodeAt(0))));
    const ps = (p) => ({
      seed: p[0],
      flux,
      ...Object.fromEntries(RippleMind.params.map((k, j) => [k, p[j + 1]])),
    });
    const piece = {
      v,
      n,
      o: { id, when, summary, mapping, label, flux, key },
      p: ps(a),
      ear,
      choice,
      other: { p: ps(b), v: bv, i },
      before,
      after,
      prev,
      created,
    };
    if (!check(piece)) throw Error('无效的邀请');
    return piece;
  }
  function url(piece) {
    return base + '#s=' + pack(piece);
  }
  function mix(song, strikes, p, volume = 0.7) {
    const pair = song.map((c) => Float32Array.from(c, (x) => x * volume));
    for (const event of strikes) {
      const { x, y, t, power } = event,
        voice = RippleInstrument.strike(p, x, y, power, rate);
      const start = Math.round(t * rate),
        level = event.reply ? 0.53 : 0.89;
      for (let c = 0; c < 2; c++) {
        const out = pair[c],
          s = voice[c];
        for (let j = 0; j < s.length && j + start < out.length; j++) out[j + start] += s[j] * level;
      }
    }
    return pair;
  }
  function wav(pair) {
    const n = pair[0].length,
      b = new ArrayBuffer(44 + n * 4),
      v = new DataView(b),
      str = (i, s) => [...s].forEach((c, j) => v.setUint8(i + j, c.charCodeAt(0)));
    str(0, 'RIFF');
    v.setUint32(4, b.byteLength - 8, true);
    str(8, 'WAVEfmt ');
    v.setUint32(16, 16, true);
    v.setUint16(20, 1, true);
    v.setUint16(22, 2, true);
    v.setUint32(24, rate, true);
    v.setUint32(28, rate * 4, true);
    v.setUint16(32, 4, true);
    v.setUint16(34, 16, true);
    str(36, 'data');
    v.setUint32(40, n * 4, true);
    let peak = 0.9;
    for (const ch of pair) for (const x of ch) peak = Math.max(peak, Math.abs(x));
    for (let i = 0; i < n; i++)
      for (let c = 0; c < 2; c++)
        v.setInt16(
          44 + i * 4 + c * 2,
          Math.round(((pair[c][i] * 0.92) / peak) * 32767 * Math.min(1, (n - i) / 1400)),
          true,
        );
    return b;
  }
  function hearLocal(data, sampleRate) {
    const n = Math.min(data.length, Math.round(sampleRate * 24)),
      v = [];
    if (n < sampleRate * 0.5) throw Error('请选择至少半秒的声音');
    for (let i = 0; i < 16; i++) {
      const a = Math.floor((i * n) / 16),
        b = Math.floor(((i + 1) * n) / 16);
      let energy = 0,
        edge = 0;
      for (let j = a; j < b; j++) {
        energy += data[j] ** 2;
        edge += Math.abs(data[j] - (data[j - 1] || 0));
      }
      v.push(0.68 * Math.sqrt(energy / (b - a)) + (0.32 * edge) / (b - a));
    }
    const peak = Math.max(...v);
    if (!(peak > 0.0001)) throw Error('没听清，请试一段更响的声音');
    const flux = v.map((x) => Math.round(Math.sqrt(x / peak) * 1000) / 1000);
    return {
      id: 'local',
      label: '身边的声音',
      when: new Date().toISOString(),
      flux,
      key: 'local-' + RippleMind.hash(flux.join(',')),
      summary:
        '我听了这段声音的前 ' + (n / sampleRate).toFixed(1) + ' 秒，把最响的部分和停顿分开。',
      mapping: '分成 16 段，提取相对响度和相邻采样变化。只留下轮廓。',
    };
  }
  return { check, rate, duration, url, pack, unpack, wav, mix, hearLocal };
})();
