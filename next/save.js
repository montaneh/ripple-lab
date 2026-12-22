function download(blob, name) {
  const el = document.createElement('a'),
    url = URL.createObjectURL(blob);
  el.download = name;
  el.href = url;
  document.body.appendChild(el);
  el.click();
  el.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
function pcm(buffer) {
  const n = buffer.length,
    b = new ArrayBuffer(44 + n * 4),
    v = new DataView(b),
    str = (i, s) => {
      for (let j = 0; j < s.length; j++) v.setUint8(i + j, s.charCodeAt(j));
    };
  str(0, 'RIFF');
  v.setUint32(4, n * 4 + 36, true);
  str(8, 'WAVEfmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 2, true);
  v.setUint32(24, buffer.sampleRate, true);
  v.setUint32(28, buffer.sampleRate * 4, true);
  v.setUint16(32, 4, true);
  v.setUint16(34, 16, true);
  str(36, 'data');
  v.setUint32(40, n * 4, true);
  for (let j = 0; j < 2; j++) {
    const chan = buffer.getChannelData(j);
    for (let i = 0; i < n; i++) {
      let x = bound(chan[i], -1, 1) * Math.min(1, (n - i) / 1200);
      v.setInt16(44 + 4 * i + 2 * j, Math.round(x * 32766), true);
    }
  }
  return new Blob([b], { type: 'audio/wav' });
}
async function pageBlob() {
  // Parse the pristine shell on the host, or reset the live offline clone.
  const hosted = !!document.querySelector('script[src]');
  const loadFile = async (url) => {
    const res = await fetch(url);
    if (!res.ok) throw Error(url);
    return res.text();
  };
  const copy = hosted
    ? new DOMParser().parseFromString(await loadFile('index.html?v=4'), 'text/html').documentElement
    : document.documentElement.cloneNode(true);
  const get = (id) => copy.querySelector('#' + id);
  if (hosted) {
    copy.querySelector('script[src^="../src/labs.js"]')?.remove();
    const link = copy.querySelector('link[rel=stylesheet]'),
      css = document.createElement('style');
    css.textContent = await loadFile(link.getAttribute('href'));
    link.replaceWith(css);
    await Promise.all(
      [...copy.querySelectorAll('script[src]')].map(async (el) => {
        const code = await loadFile(el.getAttribute('src'));
        el.removeAttribute('src');
        el.textContent = code;
      }),
    );
  }
  copy.querySelectorAll('dialog').forEach((d) => d.removeAttribute('open'));
  for (let id of [
    'lines',
    'message',
    'toast',
    'listening',
    'memory',
    'lead',
    'sublead',
    'points',
    'detail',
  ])
    get(id).replaceChildren();
  get('sensorStatus').hidden = true;
  get('sensorStatus').firstElementChild.textContent = '';
  get('lab').removeAttribute('open');
  get('learn').checked = true;
  get('sample').value = '';
  get('sensorStatus').hidden = true;
  get('htmlDown').disabled = false;
  get('wavDown').disabled = false;
  get('toast').className = '';
  get('home').href = 'https://montaneh.github.io/ripple-lab/';
  get('tideAgent').href = 'https://montaneh.github.io/ripple-lab/agent/';
  get('seaLab').href = 'https://montaneh.github.io/ripple-lab/sea/';
  get('seed').textContent = JSON.stringify({ key: Date.now().toString(36), ...project() })
    .replaceAll('<', '\\u003c')
    .replaceAll('>', '\\u003e');
  return new Blob(['<!doctype html>\n', copy.outerHTML], { type: 'text/html;charset=utf-8' });
}
by('save').onclick = () => {
  softPause();
  by('message').textContent = voice ? 'WAV 会包含本次录下的人声。' : '';
  by('share').showModal();
};
by('htmlDown').onclick = async () => {
  by('htmlDown').disabled = true;
  by('message').textContent = '正在打包乐器和乐谱…';
  try {
    download(await pageBlob(), '下一拍-我的版本.html');
    by('message').textContent = '已生成独立网页，重新打开就能演奏。';
  } catch {
    by('message').textContent = '请确认网络连接后重试。';
  } finally {
    by('htmlDown').disabled = false;
  }
};
by('wavDown').onclick = async () => {
  by('wavDown').disabled = true;
  by('message').textContent = '正在合成你的版本…';
  try {
    const list = score(take),
      vocal = voice,
      buffer = await wake();
    const c = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(
        2,
        44100 * DUR,
        44100,
      ),
      m = makeMix(c);
    const src = c.createBufferSource();
    src.buffer = buffer;
    src.connect(m);
    src.start(0);
    playBuffer(c, m, vocal, 0, 0);
    for (const e of list) note(c, m, e, e.t);
    download(pcm(await c.startRendering()), '下一拍-合奏.wav');
    by('message').textContent = '已生成合奏音频。';
  } catch (e) {
    by('message').textContent = '此浏览器未能导出声音，可先保存网页。';
  } finally {
    by('wavDown').disabled = false;
  }
};
by('lrcDown').onclick = () => {
  let text = words
    .map((w, i) => (w.trim() ? '[00:' + (i * LINE).toFixed(2).padStart(5, '0') + ']' + w : ''))
    .filter(Boolean);
  if (!text.length) {
    by('message').textContent = '请先在「填词跟唱」写下一句歌词。';
    return;
  }
  download(
    new Blob(['[ti:下一拍]\n' + text.join('\n') + '\n[00:58.80]\n'], {
      type: 'text/plain;charset=utf-8',
    }),
    '下一拍.lrc',
  );
  by('message').textContent = '已生成同步歌词。';
};
for (const x of document.querySelectorAll('.x')) x.onclick = () => x.closest('dialog').close();

fillWords(words, false);
uiState();
animate();
prepareTrack().catch(() => {});
