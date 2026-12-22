const $ = (id) => document.getElementById(id);
const icons = {
  share: 'M12 15V2M7 7l5-5 5 5M6 10H4v11h16V10h-2',
  volume: 'M3 9h4l5-4v14l-5-4H3z M16 8q4 4 0 8M19 5q7 7 0 14',
  muted: 'M3 9h4l5-4v14l-5-4H3z M16 9l6 6M22 9l-6 6',
  help: 'M12 2a10 10 0 1 0 .01 0 M9 9a3 3 0 1 1 5 2.25q-2 1-2 2.6M12 17v.2',
  book: 'M3 4q5-1 9 2 4-3 9-2v15q-5-1-9 2-4-3-9-2zM12 6v15',
  folder: 'M2 5q0-1 2-1h5l2 3h9q2 0 2 2v9q0 2-2 2H4q-2 0-2-2zM2 10h20',
  save: 'M4 4q0-1 2-1h11l4 4v12q0 2-2 2H5q-2 0-2-2V5zM8 3v6h8V3M8 21v-7h8v7',
  ripple: 'M5 9c-7 3-3 10 7 10s14-7 7-10 M9 9c-8 3 1 9 7 5q3-3-1-5 M12 3v7',
  strings: 'M3 12h1M7 7v10M11 3v18M15 5v14M19 9v6M22 12h.2',
  orbit: 'M19 5a9 9 0 1 1-3-1.5M12 10a2 2 0 1 0 .1 0M19 3a2 2 0 1 0 .1 0',
  pair: 'M7 14V6a2 2 0 0 1 4 0v6-9a2 2 0 0 1 4 0v7q6 0 6 4v2q0 3-3 6H9L2 14q1-3 5 0z',
  expand: 'M3 9V3h6M15 3h6v6M3 15v6h6M15 21h6v-6',
  shrink: 'M9 3v6H3M15 3v6h6M9 21v-6H3M15 21v-6h6',
  undo: 'M3 10h11a5 5 0 0 1 0 10H8M9 4l-6 6 6 6',
  reset: 'M3 5v6h6M3 11a9 9 0 1 1 2 7',
  copy: 'M9 9h12v12H9zM5 15H3V3h12v2',
  download: 'M12 3v12M7 10l5 5 5-5M4 16v4h16v-4',
  play: 'M7 4l12 8-12 8z',
  stop: 'M6 6h12v12H6z',
  loop: 'M4 10V8q0-3 3-3h13l-3-3M20 5l-3 3M20 14v2q0 3-3 3H4l3 3M4 19l3-3',
  pitch: 'M9 18V5l12-2v13M9 18a3 2.5 0 1 0-.01.01M21 16a3 2.5 0 1 0-.01.01',
  tone: 'M12 3a9 9 0 1 0 .01 0M12 3v18M15 4v16M18 6v12',
  close: 'M5 5l14 14M19 5 5 19',
};
function icon(id) {
  return (
    '<svg class="icon" viewBox="0 0 24 24" fill="' +
    (['play', 'stop'].includes(id) ? 'currentColor' : 'none') +
    '" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' +
    icons[id] +
    '"/></svg>'
  );
}
for (const node of document.querySelectorAll('[data-i]'))
  node.insertAdjacentHTML('afterbegin', icon(node.dataset.i));
function setIcon(id, i, name) {
  $(id).innerHTML = icon(i);
  $(id).title = name;
  $(id).setAttribute('aria-label', name);
}
const scenes = {
  ripple: ['01   /   RIPPLE', '涟漪琴', '轻触两处，听波纹相遇时的第三个声音。'],
  strings: ['02   /   STRINGS', '光弦', '横向扫过光弦，换个高度再拨一次。'],
  orbit: ['03   /   ORBIT', '轨道', '按住不放，再添一指，让两种节奏相遇。'],
};
const axes = { x: '左右位置', y: '上下位置', radius: '离中心的距离', speed: '滑动速度' };
for (const [key, label] of [
  ['pitch', '音高'],
  ['tone', '明亮度'],
]) {
  $('maps').insertAdjacentHTML(
    'beforeend',
    '<div class="row mapping"><select aria-label="控制' +
      label +
      '的动作" id="' +
      key +
      '">' +
      Object.entries(axes)
        .map(([v, l]) => '<option value="' + v + '">' + l + '</option>')
        .join('') +
      '</select><span class="mapArrow">⟶</span><label for="' +
      key +
      '">' +
      icon(key) +
      label +
      '</label></div>',
  );
}
const sliderData = [
  ['motion', '波速', 50, 175, 5],
  ['decay', '余音', 0.3, 3.5, 0.05],
  ['space', '空间', 0, 1, 0.01],
];
for (const [key, label, min, max, step] of sliderData) {
  $('sliders').insertAdjacentHTML(
    'beforeend',
    '<div class="range" id="' +
      key +
      'Row"><label for="' +
      key +
      '">' +
      label +
      '</label><input id="' +
      key +
      '" type="range" min="' +
      min +
      '" max="' +
      max +
      '" step="' +
      step +
      '"><output id="' +
      key +
      'Out" for="' +
      key +
      '"></output></div>',
  );
}
const colours = ['#087e70', '#5366b0', '#c46130', '#9463a3'];
function glyph(index) {
  const paths = [];
  for (let i = 0; i < 15; i++) {
    let d = '';
    for (let j = 0; j <= 62; j++) {
      const x = j / 62,
        k = i / 14,
        a = Math.sin(x * Math.PI);
      const y = [
        0.5 + a * 0.44 * Math.sin(x * 7.4 - 1.9 * k + 0.14) + 0.06 * (k - 0.5),
        0.5 + Math.sin(x * 11.2 + k * 2) * a * 0.39 + (0.5 - k) * 0.18,
        0.5 + a ** 0.32 * (k - 0.5) * 0.83 * (0.52 + 0.48 * Math.cos(x * 21 - 1.3 * k)),
        0.5 + Math.sin(x * 6.283 + k * 5.3) * a * 0.34 + (0.5 - k) * 0.24,
      ][index];
      d += (j ? 'L' : 'M') + (3 + j) + ' ' + (y * 38).toFixed(2);
    }
    paths.push('<path d="' + d + '"/>');
  }
  return (
    '<svg aria-hidden="true" viewBox="0 0 68 38" fill="none" stroke="' +
    colours[index] +
    '" stroke-opacity=".87" stroke-width=".86">' +
    paths.join('') +
    '</svg>'
  );
}
document
  .querySelectorAll('[data-voice]')
  .forEach((b, i) => b.insertAdjacentHTML('afterbegin', glyph(i)));
let toastTimer;
function toast(msg) {
  $('toast').textContent = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($('toast').textContent = ''), 2850);
}
function on(id, fn) {
  $(id).addEventListener('click', fn);
}
function dialog(title, html) {
  $('modalTitle').textContent = title;
  $('body').innerHTML = html;
  if (!$('modal').open) $('modal').showModal();
}
const closeModal = () => $('modal').close();
on('close', closeModal);
function help() {
  dialog(
    '三个听觉实验',
    `
 <h3>01　距离能写出节奏吗？</h3><p>用两根手指轻点水面。让落点靠近，再把它们拉远。留意第三声等了多久。单指或鼠标可以打开「模拟双指」，改变与画面中心的距离。</p>
 <h3>02　一笔能变成几种旋律？</h3><p>点录制，画一道弧线，按停止。播放时切换光弦，把弦数从 7 改为 16。也可以把音高交给滑动速度，在自由音阶下听细小差别。</p>
 <h3>03　手指能组成一支乐队吗？</h3><p>切到轨道，按住两处。一指留在最左，一指放在靠右处，听两组脉冲何时重合。松开手指就让那一组停下来。</p>
 <h3>把你的规则留下</h3><p>点复制图标把 A 复制到 B，只改 B 中的一项。循环播放同一段动作，在 A 和 B 间切换。两套规则都随作品保存。导出 JSON 可在另一台设备继续，WAV 带走当前版本的声音。</p>
 <p>支持最多五个触点。键盘 A S D F G H J K L 可演奏，空格播放或停止，Esc 退出放大。</p>
 <button id="go" class="solid">开始尝试</button>`,
  );
  on('go', closeModal);
}
on('help', help);
on('guide', help);
function mark(key, val) {
  for (const n of document.querySelectorAll('[data-' + key + ']'))
    n.setAttribute('aria-pressed', String(n.dataset[key] === String(val)));
}
function paintSlider(input) {
  input.style.setProperty(
    '--pct',
    (100 * (Number(input.value) - Number(input.min))) / (Number(input.max) - Number(input.min)) +
      '%',
  );
}
function controls(s, active) {
  const [code, title, hint] = scenes[s.mode];
  $('scene').textContent = code;
  $('title').textContent = title;
  $('hint').textContent =
    s.mode === 'ripple' && !s.harmony ? '沿水面划过，试试把一笔变成旋律。' : hint;
  for (const key of ['mode', 'voice', 'scale', 'count']) mark(key, s[key]);
  mark('slot', active);
  for (const key of ['tone', 'pitch']) $(key).value = s[key];
  $('harmony').setAttribute('aria-checked', s.harmony);
  $('countRow').hidden = s.mode !== 'strings';
  $('motionRow').hidden = s.mode === 'strings';
  $('orbitRow').hidden = s.mode !== 'orbit';
  $('harmonyRow').hidden = s.mode !== 'ripple';
  $('motionRow').firstElementChild.textContent = s.mode === 'ripple' ? '波速' : '速度';
  for (const [key] of sliderData) {
    $(key).value = s[key];
    paintSlider($(key));
    $(key + 'Out').textContent =
      key === 'space'
        ? Math.round(s.space * 100) + '%'
        : key === 'decay'
          ? s.decay.toFixed(2) + ' s'
          : s.mode === 'orbit'
            ? s.motion + ' BPM'
            : (s.motion / 100).toFixed(2) + '×';
  }
}
function timeline(notes, duration) {
  const cv = $('timeline'),
    c = cv.getContext('2d'),
    w = cv.width,
    h = cv.height;
  c.clearRect(0, 0, w, h);
  const levels = new Float32Array(170);
  for (const n of notes) {
    const start = Math.floor((n.t / duration) * levels.length);
    for (let i = start; i < start + 17 && i < levels.length; i++) {
      const a = n.gain * Math.exp(-(i - start) * 0.19);
      levels[i] = Math.max(levels[i], a * (0.72 + 0.28 * Math.sin(i * 4.71 + n.hz)));
    }
  }
  for (let i = 0; i < levels.length; i++) {
    const v = levels[i],
      r = 1.7 + v * 55;
    c.fillStyle = v > 0.03 ? '#318877' : '#b1c3b8';
    c.fillRect((i * w) / levels.length, h * 0.5 - r, 4.3, 2 * r);
  }
}
function meter(t, hit) {
  const c = $('meter').getContext('2d');
  c.clearRect(0, 0, 150, 48);
  for (let j = 0; j < 29; j++) {
    const amp = hit ? Math.exp(-Math.max(0, t - hit.t) * 2) : 0;
    const r =
      1.7 +
      (5 + amp * 14) * (0.5 + 0.5 * Math.sin(j * 1.41 - t * 8)) * Math.sin((Math.PI * j) / 29) +
      2 * Math.sin(j * 1.3) ** 2;
    c.fillStyle = '#e3fff5';
    c.fillRect(5 * j, 24 - r, 2.8, r * 2);
  }
  const text = hit && t - hit.t < 2 ? Math.round(hit.hz) + ' Hz' : '— Hz';
  if ($('pitchValue').textContent !== text) $('pitchValue').textContent = text;
}
