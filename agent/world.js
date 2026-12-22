// Public observations only. Every adapter returns real samples tagged with UTC
// times. Musical scaling is deliberately separate from measurement and QC.
globalThis.RippleWorld = (() => {
  'use strict';
  const clamp = (x) => Math.max(0, Math.min(1, x));
  const number = (x) =>
    typeof x === 'number'
      ? x
      : typeof x === 'string' && /^-?\d+(\.\d+)?$/.test(x.trim())
        ? Number(x)
        : NaN;

  // CO-OPS is queried in GMT. SWPC's time_tag is UTC even without a suffix.
  function utc(text) {
    if (
      typeof text !== 'string' ||
      !/^\d{4}-\d\d-\d\d[ T]\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)?$/.test(text)
    )
      return NaN;
    return Date.parse(text.replace(' ', 'T') + (/(Z|[+-]\d\d:\d\d)$/.test(text) ? '' : 'Z'));
  }

  const feeds = [
    {
      id: 'quake',
      label: '全球地震',
      link: 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/geojson.php',
      url: 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_day.geojson',
      maxAge: 24,
      read(data) {
        return data.features.map((event) => {
          const p = event?.properties;
          const v = number(p?.mag);
          if (!event?.id || p?.type !== 'earthquake' || v < 2.5 || v > 10) return;
          return { at: p.time, v, ref: event.id };
        });
      },
      summary: (last) => 'USGS 记录的最近一次 M≥2.5 地震为 M' + last.v,
      mapping: '按时间取最近 16 次地震，震级从 M2.5 到 M6.5 映为 0 到 1，更大按 1 计。',
      scale: (v) => (v - 2.5) / 4,
    },
    {
      id: 'tide',
      label: '旧金山潮位',
      link: 'https://tidesandcurrents.noaa.gov/stationhome.html?id=9414290',
      url: 'https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?product=water_level&application=ripple&range=8&station=9414290&datum=MLLW&time_zone=gmt&units=metric&format=json',
      maxAge: 2,
      read(data) {
        if (data.metadata?.id !== '9414290') throw Error('潮位站编号不符');
        return data.data.map((row) => {
          // For preliminary heights the first flag counts discarded samples.
          // For verified heights that same field marks an inferred reading.
          if (!['p', 'v'].includes(row?.q) || !/^\d+,0,0,0$/.test(row.f)) return;
          if (row.q === 'v' && row.f !== '0,0,0,0') return;
          const v = number(row.v);
          if (Math.abs(v) > 10) return;
          return { at: utc(row.t), v, ref: row.q };
        });
      },
      summary: (last) =>
        '旧金山站' +
        (last.ref === 'p' ? '初测' : '核定') +
        '水位 ' +
        last.v.toFixed(3) +
        ' 米（相对 MLLW）',
      mapping: '最近 16 次有效水位按时间排列，最低为 0，最高为 1，全部持平取 0.5。',
      scale: (v, min, max) => (min === max ? 0.5 : (v - min) / (max - min)),
    },
    {
      id: 'magnet',
      label: '地磁变化',
      link: 'https://www.spaceweather.gov/products/planetary-k-index',
      url: 'https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json',
      maxAge: 12,
      read(data) {
        return data.map((row) => {
          const v = number(row?.Kp);
          if (v < 0 || v > 9 || !(number(row?.station_count) > 0)) return;
          return { at: utc(row.time_tag), v };
        });
      },
      summary: (last) => 'NOAA 最新三小时行星地磁指数 Kp 估计值为 ' + last.v.toFixed(2),
      mapping: '依次取最近 16 个三小时时段的 Kp 估计值，每个数除以 9。',
      scale: (v) => v / 9,
    },
    {
      id: 'wind',
      label: '纽约风速',
      link: 'https://www.weather.gov/wrh/timeseries?site=KJFK',
      url: 'https://api.weather.gov/stations/KJFK/observations?limit=32',
      maxAge: 12,
      read(data) {
        return data.features.map((event) => {
          const p = event?.properties,
            speed = p?.windSpeed;
          if (p?.stationId !== 'KJFK' || !speed || ['X', 'Q', 'B'].includes(speed.qualityControl))
            return;
          const unit = speed.unitCode;
          if (unit !== 'wmoUnit:km_h-1' && unit !== 'wmoUnit:m_s-1') return;
          const v = number(speed.value) / (unit === 'wmoUnit:km_h-1' ? 3.6 : 1);
          if (v < 0 || v > 120) return;
          return { at: utc(p.timestamp), v };
        });
      },
      summary: (last) => '纽约肯尼迪机场最近一次实测风速 ' + last.v.toFixed(1) + ' 米/秒',
      mapping: '按时间取最近 16 次有效风速，0 到 15 米/秒映为 0 到 1，更高按 1 计。',
      scale: (v) => v / 15,
    },
  ];
  const sources = feeds.map(({ id, label, link }) => ({ id, label, link }));

  // Check the actual decompressed body as well as any declared byte count.
  async function fetchFeed(url) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    const limit = 256 * 1024;
    try {
      const response = await fetch(url, {
        signal: controller.signal,
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        mode: 'cors',
        redirect: 'error',
        headers: globalThis.process?.versions?.node ? { 'User-Agent': 'RippleLab/1.0' } : {},
      });
      if (response.status !== 200) throw Error('观测站返回 HTTP ' + response.status);
      if (Number(response.headers.get('content-length')) > limit) throw Error('观测数据过大');
      const reader = response.body.getReader(),
        decoder = new TextDecoder();
      let bytes = 0,
        text = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > limit) throw Error('观测数据过大');
        text += decoder.decode(value, { stream: true });
      }
      return JSON.parse(text + decoder.decode());
    } catch (error) {
      if (controller.signal.aborted) throw Error('读取观测数据超时');
      controller.abort();
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  // Include earlier measurements as well as the latest timestamp so a
  // correction to any played point creates a new key. Ignore fetch metadata.
  function keyFor(id, rows) {
    let hash = 2166136261;
    for (const ch of JSON.stringify(rows)) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619);
    return id + '-' + rows[15].at + '-' + (hash >>> 0).toString(36);
  }

  async function observe(id) {
    const feed = feeds.find((item) => item.id === id);
    if (!feed) throw Error('未知观测来源');
    const data = await fetchFeed(feed.url);
    const now = Date.now(),
      seen = new Set();
    const rows = feed
      .read(data)
      .filter((row) => {
        if (
          !Number.isFinite(row?.v) ||
          !Number.isSafeInteger(row.at) ||
          row.at <= 0 ||
          row.at > now + 300000
        )
          return false;
        const identity = id === 'quake' ? row.ref : row.at;
        if (seen.has(identity)) return false;
        seen.add(identity);
        return true;
      })
      .sort((a, b) => a.at - b.at)
      .slice(-16);
    if (rows.length !== 16) throw Error(feed.label + '有效观测不足 16 条');
    const last = rows[15];
    if (now - last.at > feed.maxAge * 3600000) throw Error(feed.label + '观测已过期');
    const values = rows.map((row) => row.v),
      min = Math.min(...values),
      max = Math.max(...values);
    const flux = values.map((v) => clamp(feed.scale(v, min, max)));
    return {
      id,
      label: feed.label,
      link: feed.link,
      when: new Date(last.at).toISOString(),
      summary: feed.summary(last),
      mapping: feed.mapping,
      flux,
      key: keyFor(id, rows),
    };
  }

  return { sources, observe };
})();
