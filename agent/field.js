// Curated CC0 field recordings, not live microphones. The file pages below
// document each recording and its creator. Only the requested PCM excerpt is
// read into memory, and only a relative energy contour leaves this adapter.
globalThis.RippleField = (() => {
  'use strict';
  const source = {
    id: 'field',
    label: '声音采集',
    link: 'https://commons.wikimedia.org/wiki/Category:Audio_files',
  };

  // Offsets, sample formats and total byte counts were checked against the
  // original RIFF/WAVE files. No untrusted URL, offset or codec is accepted.
  const recordings = [
    {
      slug: 'chickadee',
      title: '黑顶山雀',
      author: '*ngoomie',
      path: 'f/f7/Black-capped_Chickadee_201947598.wav',
      size: 1161666,
      offset: 44,
      rate: 44100,
      channels: 1,
      bytes: 2,
      seconds: 3,
      starts: [0, 4, 9],
    },
    {
      slug: 'train',
      title: '墨西哥沙漠列车',
      author: 'felix.blume',
      path: '6/67/Train_passing_by_in_the_Wirikuta_Desert_%28Mexico%2C_SLP%29.wav',
      size: 88828426,
      offset: 1024,
      rate: 96000,
      channels: 2,
      bytes: 3,
      seconds: 0.75,
      starts: [4, 57, 106],
    },
    {
      slug: 'rain',
      title: '伊利诺伊林雨',
      author: 'kvgarlic',
      path: 'b/b6/Light_Rain_Distant_Thunder_July_5th_2016.wav',
      size: 42295240,
      offset: 44,
      rate: 48000,
      channels: 2,
      bytes: 4,
      seconds: 1,
      starts: [2, 20, 62],
    },
    {
      slug: 'magpie',
      title: '黑嘴喜鹊',
      author: '*ngoomie',
      path: '0/06/Black-billed_Magpie_202284459.wav',
      size: 3608414,
      offset: 44,
      rate: 44100,
      channels: 1,
      bytes: 2,
      seconds: 3,
      starts: [0, 17, 29],
    },
    {
      slug: 'bell',
      title: '自行车铃',
      author: 'marcolo91',
      path: '9/97/156064_marcolo91_bicycle-bell.wav',
      size: 97464,
      offset: 44,
      rate: 44100,
      channels: 2,
      bytes: 2,
      seconds: 0.55,
      starts: [0],
    },
  ];

  const catalog = recordings
    .flatMap((file) =>
      file.starts.map((start, order) => ({
        file,
        start,
        order,
        key: 'field-v1-' + file.slug + '-' + start,
        link: 'https://commons.wikimedia.org/wiki/File:' + file.path.split('/').at(-1),
      })),
    )
    .sort((a, b) => a.order - b.order);
  const clips = catalog.map(({ key, file, link }) => ({
    key,
    title: file.title,
    author: file.author,
    link,
  }));
  const linkFor = (key) => catalog.find((item) => item.key === key)?.link || '';

  // Require a single exact partial response. Never accept a full, potentially
  // multi-minute recording from a proxy that strips the Range header.
  let retryAt = 0;
  async function excerpt(file, start) {
    if (Date.now() < retryAt) throw Error('录音站暂时限流');
    const stride = file.channels * file.bytes;
    const length = Math.round(file.seconds * file.rate) * stride;
    const first = file.offset + start * file.rate * stride;
    const range = first + '-' + (first + length - 1);
    const controller = new AbortController(),
      timer = setTimeout(() => controller.abort(), 10000);
    try {
      const headers = { Range: 'bytes=' + range };
      if (globalThis.process?.versions?.node) headers['User-Agent'] = 'RippleLab/1.0';
      const response = await fetch('https://upload.wikimedia.org/wikipedia/commons/' + file.path, {
        headers,
        mode: 'cors',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        redirect: 'error',
        signal: controller.signal,
      });
      if (response.status === 429) {
        retryAt = Date.now() + 1000 * (Number(response.headers.get('retry-after')) || 600);
        throw Error('录音站暂时限流');
      }
      if (
        response.status !== 206 ||
        response.headers.get('content-range') !== 'bytes ' + range + '/' + file.size
      ) {
        throw Error('录音片段不可用或原文件已变化');
      }
      const reader = response.body.getReader(),
        bytes = new Uint8Array(length);
      let offset = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value.length > length - offset) throw Error('录音片段超过上限');
        bytes.set(value, offset);
        offset += value.length;
      }
      if (offset !== length) throw Error('录音片段不完整');
      return new DataView(bytes.buffer);
    } finally {
      clearTimeout(timer);
      controller.abort();
    }
  }

  function analyse(view, file) {
    const { bytes, channels } = file,
      stride = bytes * channels;
    const frameCount = view.byteLength / stride;
    function sample(i) {
      if (bytes === 2) return view.getInt16(i, true) / 32768;
      if (bytes === 3) return (view.getUint16(i, true) + view.getInt8(i + 2) * 65536) / 8388608;
      return view.getFloat32(i, true);
    }
    const amplitudes = Array.from({ length: 16 }, (_, i) => {
      const first = Math.floor((i * frameCount) / 16) * stride;
      const end = Math.floor(((i + 1) * frameCount) / 16) * stride;
      let sum = 0;
      for (let j = first; j < end; j += bytes) sum += sample(j) ** 2;
      return Math.sqrt(sum / ((end - first) / bytes));
    });
    const peak = Math.max(...amplitudes);
    if (!(peak > 0 && peak <= 1)) throw Error('无法提取该录音的强弱变化');
    return amplitudes.map((value) => value / peak);
  }

  async function observe(seenKeys = []) {
    const seen = new Set(seenKeys);
    const { file, key, start, link } = catalog.find((item) => !seen.has(item.key)) || catalog[0];
    const flux = analyse(await excerpt(file, start), file);
    return {
      id: source.id,
      label: source.label,
      key,
      link,
      when: new Date().toISOString(),
      flux,
      summary:
        file.title +
        '录音第 ' +
        start +
        '–' +
        (start + file.seconds) +
        ' 秒，第 ' +
        (flux.indexOf(1) + 1) +
        ' 段最强（' +
        file.author +
        '，CC0）',
      mapping: '把录音片段按时间均分成 16 段，计算每段所有声道的均方根振幅，再除以最大值。',
    };
  }
  return { source, clips, linkFor, observe };
})();
