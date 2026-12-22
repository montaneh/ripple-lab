(() => {
  const surface = $('surface'),
    storeKey = 'ripple-lab.library.1';
  const ratio = () => Lab.clamp(surface.clientWidth / surface.clientHeight, 0.2, 6);
  const clock = () => performance.now() / 1000;
  const now = () => Math.round(clock() * 1000);
  const slots = [Lab.defaults('ripple'), Lab.defaults('ripple')];
  const pointers = new Map(),
    down = new Map();
  const historyBySlot = [new Map(), new Map()];
  if (location.hash.startsWith('#patch1=')) {
    try {
      slots[0] = Lab.decode(location.hash);
      slots[1] = Lab.defaults(slots[0].mode);
      toast('已载入分享的乐器，轻触即可演奏。');
    } catch {
      toast('乐器链接有误，已载入默认涟漪琴。');
    }
  }
  let active = 0,
    s = slots[active],
    clip = Lab.demo(),
    example = true,
    name = '';
  let recording = null,
    undo = null,
    live,
    buffer = [],
    playing = false,
    loop = false,
    pair = false;
  let start = 0,
    notes = [],
    duration = 0,
    index = 0,
    volume = 0.68,
    lastVolume = 0.68;
  let nextId = 0,
    baseline = now(),
    dirty = false;
  const settings = () => ({ ...s, volume });
  function unlock() {
    try {
      Sound.start();
      Sound.level(volume);
      return true;
    } catch {
      toast('当前浏览器无法启动声音，请换用支持 Web Audio 的浏览器。');
      return false;
    }
  }
  function liveReset() {
    pointers.clear();
    down.clear();
    buffer = [];
    baseline = now();
    live = Lab.engine(s, ratio(), (hit) => {
      buffer.push(hit);
      Sound.play(hit, settings());
    });
  }
  function score() {
    notes = Lab.score(clip, s);
    duration = Math.max(clip.ms / 1000, (notes.at(-1)?.t ?? 0) + 0.14);
    timeline(notes, duration);
  }
  function nextBeatLink() {
    const phrase = [];
    if (!example && notes.length) {
      // Map horizontal position to the four pads. Several strings can land
      // on one pad at the same instant, so keep only the strongest strike.
      const first = notes[0].t;
      const last = [];
      for (const { t, x, gain } of notes) {
        const time = Math.round((t - first) * 1000) / 1000;
        if (time >= 4.8) break;
        const lane = Lab.clamp(Math.floor(x * 4), 0, 3);
        const power = Math.round(Lab.clamp(gain, 0.3, 1) * 100) / 100;
        if (last[lane]?.[0] === time) {
          last[lane][2] = Math.max(last[lane][2], power);
        } else if (phrase.length < 24) {
          last[lane] = [time, lane, power];
          phrase.push(last[lane]);
        } else break;
      }
    }
    const link = $('carry');
    link.hidden = !phrase.length || !!recording;
    link.href = phrase.length
      ? 'next/?from=studio#play=' + encodeURIComponent(JSON.stringify(phrase))
      : 'next/';
  }
  function sec(value) {
    return '0:' + Math.max(0, value).toFixed(1).padStart(4, '0');
  }
  function updateTime(elapsed, total = duration) {
    const label = sec(elapsed) + ' / ' + sec(total);
    if ($('time').textContent !== label) $('time').textContent = label;
    $('cursor').style.left = Lab.clamp(elapsed / total) * 100 + '%';
  }
  function refresh() {
    controls(s, active);
    score();
    nextBeatLink();
    $('take').textContent = example ? '示范手势' : '我的手势';
    $('undo').hidden = !undo;
    updateTime(0);
  }
  function stop(quiet = true) {
    if (quiet) Sound.stop();
    playing = false;
    index = 0;
    setIcon('play', 'play', '播放');
    liveReset();
    updateTime(0);
  }
  function playAt(offset = 0) {
    if (!unlock()) return;
    stop();
    playing = true;
    start = Sound.time() - offset;
    index = notes.findIndex((n) => n.t >= offset - 0.005);
    if (index < 0) index = notes.length;
    setIcon('play', 'stop', '停止');
    schedule();
  }
  function schedule() {
    if (!playing) return;
    const elapsed = Sound.time() - start;
    while (index < notes.length && notes[index].t < elapsed + 0.095) {
      const hit = notes[index++];
      if (hit.t >= elapsed - 0.12) Sound.play(hit, settings(), hit.t - elapsed);
    }
    if (elapsed >= duration) {
      if (loop) {
        start += duration * Math.floor(elapsed / duration);
        index = 0;
        schedule();
      } else stop(false);
    }
  }
  setInterval(schedule, 25);
  function play() {
    if (recording) finish();
    if (playing) stop();
    else playAt();
  }
  on('play', play);
  on('loop', () => {
    loop = !loop;
    $('loop').setAttribute('aria-pressed', loop);
    toast(loop ? '已开启循环播放' : '已关闭循环播放');
  });
  function change(edit, hard = true) {
    if (recording) {
      toast('请先停止录制，再修改这段手势的规则。');
      controls(s, active);
      return;
    }
    const t = playing ? Math.max(0, Sound.time() - start) : 0;
    edit();
    s = slots[active];
    dirty = true;
    refresh();
    if (playing) playAt(t % duration);
    else if (hard) {
      Sound.stop();
      liveReset();
    }
  }
  for (const [key, group] of [
    ['mode', 'modes'],
    ['voice', 'voices'],
    ['scale', 'scales'],
    ['count', 'counts'],
    ['slot', 'versions'],
  ]) {
    $(group).addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b || !(key in b.dataset)) return;
      const value = b.dataset[key];
      if (String(key === 'slot' ? active : s[key]) === value) return;
      change(() => {
        if (key === 'mode') {
          historyBySlot[active].set(s.mode, { ...s });
          slots[active] = historyBySlot[active].get(value) ?? Lab.defaults(value);
        } else if (key === 'slot') active = Number(value);
        else s[key] = key === 'count' ? Number(value) : value;
      });
    });
  }
  for (const key of ['pitch', 'tone'])
    $(key).onchange = () => change(() => (s[key] = $(key).value));
  on('harmony', () => change(() => (s.harmony = !s.harmony)));
  on('reset', () =>
    change(() => {
      slots[active] = Lab.defaults(s.mode);
      toast('已恢复本组默认设置');
    }),
  );
  on('copy', () => {
    if (recording) {
      toast('请先停止录制');
      return;
    }
    const next = active ? 0 : 1,
      old = { ...slots[next] };
    const apply = () =>
      change(() => {
        slots[next] = { ...s };
        active = next;
        toast('已复制，正在编辑 ' + (next ? 'B' : 'A') + ' 组');
      });
    if (
      JSON.stringify(old) !== JSON.stringify(Lab.defaults('ripple')) &&
      JSON.stringify(old) !== JSON.stringify(s)
    ) {
      confirmAction('复制规则', '覆盖另一组的声音设置？手势会保留。', '复制', apply);
    } else apply();
  });
  for (const [key] of sliderData) {
    $(key).oninput = () => change(() => (s[key] = Number($(key).value)), key === 'motion');
  }
  function setVolume(v) {
    volume = v;
    if (v > 0) lastVolume = v;
    Sound.level(v);
    $('volume').value = v * 100;
    paintSlider($('volume'));
    setIcon('mute', v ? 'volume' : 'muted', v ? '静音' : '恢复声音');
  }
  $('volume').oninput = () => setVolume(Number($('volume').value) / 100);
  on('mute', () => setVolume(volume ? 0 : lastVolume));
  on('pair', () => {
    pair = !pair;
    $('pair').setAttribute('aria-pressed', pair);
    toast(pair ? '轻点一侧，画面另一侧会同时落下一指。' : '已关闭模拟双指');
  });
  function focus() {
    if (recording) {
      toast('停止录制后可改变画幅');
      return;
    }
    const full = document.body.classList.toggle('focus');
    setIcon('expand', full ? 'shrink' : 'expand', full ? '退出放大' : '放大演奏区');
  }
  on('expand', focus);
  function recUI(on) {
    $('record').classList.toggle('rec', on);
    $('led').classList.toggle('rec', on);
    $('record').lastElementChild.textContent = on ? '停止' : '录制';
    $('record').title = on ? '停止录制' : '录制手势';
    $('record').setAttribute('aria-label', $('record').title);
    $('undo').hidden = !!on || !undo;
  }
  function record() {
    if (recording) {
      finish();
      return;
    }
    if (!unlock()) return;
    stop();
    recording = { points: [], ms: 0, ratio: ratio(), origin: null };
    recUI(true);
    $('carry').hidden = true;
    $('take').textContent = '等待触碰';
    timeline([], 30);
    updateTime(0, 30);
    toast('触碰开始录制，最长 30 秒。');
  }
  function finish() {
    if (!recording) return;
    const r = recording;
    recording = null;
    if (r.points.length) {
      undo = { clip, example, name };
      const ms = Lab.clamp(now() - r.origin, 400, 30000);
      for (const [id, p] of down) r.points.push([ms, id, p.X, p.Y, 2]);
      clip = { points: r.points, ms, ratio: r.ratio };
      example = false;
      name = '';
      dirty = true;
      toast('手势已录好。点播放，试试另一种声音。');
    } else toast('没有录到手势，已保留原来的片段。');
    recUI(false);
    stop();
    refresh();
  }
  on('record', record);
  on('undo', () => {
    if (!undo) return;
    stop();
    ({ clip, example, name } = undo);
    undo = null;
    dirty = true;
    refresh();
    toast('已还原上一段手势');
  });
  function point(id, x, y, op) {
    const X = Math.round(Lab.clamp(x) * 1000),
      Y = Math.round(Lab.clamp(y) * 1000);
    const stamp = now();
    if (recording && recording.origin === null) {
      recording.origin = stamp;
      baseline = stamp;
      $('take').textContent = '正在录制';
    }
    const ms = recording ? Math.min(30000, stamp - baseline) : stamp - baseline;
    const prev = down.get(id);
    if (op === 1 && (!prev || ms - prev.at < 14 || (X === prev.X && Y === prev.Y))) return;
    if (op === 2) down.delete(id);
    else down.set(id, { X, Y, x: X / 1000, y: Y / 1000, at: ms });
    const frame = [ms, id, X, Y, op];
    live.point(frame);
    if (recording) {
      recording.points.push(frame);
      if (recording.points.length >= 11980) finish();
    }
    if (op !== 2)
      $('readout').textContent = 'X ' + (X / 1000).toFixed(2) + '    Y ' + (Y / 1000).toFixed(2);
  }
  function begin(key, x, y, mirror = false) {
    if (pointers.has(key) || down.size >= 5 || !unlock()) return;
    if (playing) stop();
    if (!down.size && !buffer.length && (!recording || recording.origin === null)) liveReset();
    const ids = [];
    pointers.set(key, ids);
    for (let count = 0; count < (mirror ? 2 : 1) && down.size < 5; count++) {
      let id = nextId++ % 10;
      while (down.has(id)) id = nextId++ % 10;
      ids.push(id);
      point(id, count ? 1 - x : x, count ? 1 - y : y, 0);
      if (!pointers.has(key)) break;
    }
  }
  function release(key) {
    const ids = pointers.get(key) || [];
    for (const id of ids) {
      const p = down.get(id);
      if (p) point(id, p.x, p.y, 2);
    }
    pointers.delete(key);
  }
  function locationOf(e) {
    const r = surface.getBoundingClientRect();
    return [Lab.clamp((e.clientX - r.left) / r.width), Lab.clamp((e.clientY - r.top) / r.height)];
  }
  surface.onpointerdown = (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    surface.setPointerCapture(e.pointerId);
    begin(e.pointerId, ...locationOf(e), pair);
  };
  surface.onpointermove = (e) => {
    const [x, y] = locationOf(e);
    if (!playing) $('readout').textContent = 'X ' + x.toFixed(2) + '    Y ' + y.toFixed(2);
    const ids = pointers.get(e.pointerId);
    ids?.forEach((id, i) => point(id, i ? 1 - x : x, i ? 1 - y : y, 1));
  };
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture'])
    surface.addEventListener(ev, (e) => release(e.pointerId));
  surface.oncontextmenu = (e) => e.preventDefault();
  document.addEventListener('keydown', (e) => {
    if ($('modal').open || e.altKey || e.ctrlKey || e.metaKey || e.repeat) return;
    if (e.key === 'Escape' && document.body.classList.contains('focus')) {
      focus();
      return;
    }
    if (e.code === 'Space' && !e.target.closest('button,select,input')) {
      e.preventDefault();
      play();
      return;
    }
    if (e.target.closest('input,select')) return;
    const i = 'ASDFGHJKL'.indexOf(e.key.toUpperCase());
    if (i >= 0) {
      e.preventDefault();
      begin(e.code, 0.1 + i * 0.1, 0.89 - i * 0.098);
    }
  });
  document.addEventListener('keyup', (e) => release(e.code));
  window.addEventListener('blur', () => {
    for (const id of [...pointers.keys()]) release(id);
  });
  function leave() {
    if (recording) finish();
    else stop();
  }
  window.addEventListener('ripple:leave', leave);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) leave();
  });
  function frame() {
    requestAnimationFrame(frame);
    if (document.hidden || document.documentElement.hasAttribute('data-lab-away')) return;
    let contacts, hits, t, aspect, idle;
    if (playing) {
      t = Math.max(0, Sound.time() - start);
      aspect = clip.ratio;
      hits = notes.filter((n) => n.t <= t && n.t >= t - 2.65);
      const positions = new Map();
      for (const [ms, id, x, y, op] of clip.points) {
        if (ms > t * 1000) break;
        if (op === 2) positions.delete(id);
        else positions.set(id, { x: x / 1000, y: y / 1000 });
      }
      contacts = [...positions.values()];
      idle = false;
      updateTime(t);
    } else {
      t = (now() - baseline) / 1000;
      if (recording?.origin != null) {
        if (t >= 30 || recording.points.length >= 11980) {
          finish();
          return;
        }
        updateTime(t, 30);
        timeline(buffer, 30);
      }
      live.advance(t);
      buffer = buffer.filter((n) => n.t > t - 2.65);
      hits = buffer;
      contacts = [...down.values()];
      idle = !contacts.length && !hits.length;
      aspect = recording?.ratio ?? ratio();
    }
    if (idle && frame.last && clock() - frame.last < 1 / 26) return;
    frame.last = clock();
    Stage.draw(t, hits, contacts, s, idle, aspect);
    meter(t, hits.at(-1));
  }
  function download(file, blob) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = file;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
  function filename(value) {
    return value.replace(/[^\p{L}\p{N}_ -]/gu, '_').trim() || 'Ripple-Lab';
  }
  on('export', async () => {
    if (recording) finish();
    if (!volume) {
      toast('当前已静音，请恢复音量再导出。');
      return;
    }
    const file = filename(name || 'Ripple-Lab-' + s.mode) + '-' + (active ? 'B' : 'A') + '.wav';
    $('export').disabled = true;
    toast('正在合成双声道 WAV…');
    try {
      const blob = await Sound.render(notes, settings(), duration);
      download(file, blob);
      toast('已生成 ' + file);
    } catch {
      toast('导出失败。可保存为 JSON 后在其他浏览器重试。');
    } finally {
      $('export').disabled = false;
    }
  });
  function confirmAction(title, description, button, apply) {
    dialog(
      title,
      '<p id="ask"></p><div class="row"><button id="cancel">取消</button><button id="yes" class="solid"></button></div>',
    );
    $('ask').textContent = description;
    $('yes').textContent = button;
    on('cancel', closeModal);
    on('yes', () => {
      closeModal();
      apply();
    });
  }
  function library() {
    const list = JSON.parse(localStorage.getItem(storeKey) || '[]');
    if (!Array.isArray(list)) throw Error('Invalid library');
    return list.map(Lab.project);
  }
  function write(list) {
    localStorage.setItem(storeKey, JSON.stringify(list));
  }
  function exportProject(doc) {
    download(
      filename(doc.name) + '.ripple.json',
      new Blob([JSON.stringify(doc)], { type: 'application/json' }),
    );
  }
  function share() {
    const url = 'https://montaneh.github.io/ripple-lab/' + Lab.encode(s);
    dialog(
      '分享这件乐器',
      '<p>对方会得到当前一组声音规则，打开就能弹奏。链接中不包含你的作品名称和录制手势。</p><input id="link" readonly aria-label="乐器链接"><div class="row"><button class="solid" id="copyLink">复制链接</button></div><p role="status" id="linkState"></p>',
    );
    $('link').value = url;
    $('link').onclick = () => $('link').select();
    on('copyLink', async () => {
      try {
        await navigator.clipboard.writeText(url);
        $('linkState').textContent = '链接已复制。';
      } catch {
        $('link').select();
        $('linkState').textContent = '已选中链接，请手动复制。';
      }
    });
  }
  on('share', share);
  function save() {
    if (recording) finish();
    dialog(
      '保存作品',
      '<form id="form"><label for="name">作品名称</label><input id="name" required maxlength="60" placeholder="给这段声音起个名字"><p>收录这段手势和 A、B 两组规则。保存在当前浏览器，也可以下载一份可交换的作品文件。</p><div class="row"><button class="solid" type="submit">存到作品夹</button><button type="button" id="json">下载 JSON</button></div><p id="error" role="status"></p></form>',
    );
    $('name').value =
      name ||
      scenes[s.mode][1] + ' · ' + (example ? '初遇' : new Date().toLocaleDateString('zh-CN'));
    $('name').select();
    function current() {
      const value = $('name').value.trim();
      if (!value) {
        $('error').textContent = '请填写作品名称。';
        return;
      }
      return Lab.project({ version: 1, name: value, example, clip, active, patches: slots });
    }
    $('form').onsubmit = (e) => {
      e.preventDefault();
      const doc = current();
      if (!doc) return;
      try {
        const list = library();
        list.unshift(doc);
        write(list);
        dirty = false;
        name = doc.name;
        closeModal();
        toast('已存入作品夹 · ' + name);
      } catch {
        $('error').textContent = '当前浏览器无法保存，或本地空间已满。请下载 JSON。';
      }
    };
    on('json', () => {
      const doc = current();
      if (doc) {
        exportProject(doc);
        closeModal();
      }
    });
  }
  on('save', save);
  function load(doc) {
    const apply = () => {
      stop();
      closeModal();
      historyBySlot.forEach((h) => h.clear());
      slots.splice(0, 2, ...doc.patches);
      active = doc.active;
      s = slots[active];
      name = doc.name;
      example = doc.example;
      clip = doc.clip;
      liveReset();
      undo = null;
      dirty = false;
      refresh();
      toast('已载入 · ' + name);
    };
    if (dirty) confirmAction('打开作品', '替换工作台上还未保存的手势和规则？', '打开', apply);
    else apply();
  }
  function showLibrary() {
    if (recording) finish();
    dialog(
      '作品夹',
      '<div class="row"><button class="solid" id="pick">导入 JSON</button><button id="demo">载入示范</button></div><p id="state"></p><div id="list"></div>',
    );
    on('pick', () => $('import').click());
    on('demo', () =>
      load({
        name: '初遇',
        patches: [Lab.defaults('ripple'), Lab.defaults('strings')],
        clip: Lab.demo(),
        active: 0,
        example: true,
      }),
    );
    let list;
    try {
      list = library();
    } catch {
      $('state').textContent = '无法读取当前浏览器中的作品。可导入 JSON 继续。';
      return;
    }
    $('state').textContent = list.length
      ? '仅保存在这台设备的当前浏览器。'
      : '这里还没有作品。录下一段手势，试着保存它。';
    list.forEach((doc, i) => {
      const item = document.createElement('div');
      item.className = 'item row';
      const title = document.createElement('b');
      title.textContent = doc.name;
      item.append(title);
      function button(text, action) {
        const b = document.createElement('button');
        b.textContent = text;
        b.onclick = action;
        item.append(b);
      }
      button('打开', () => load(doc));
      button('JSON', () => exportProject(doc));
      button('删除', () =>
        confirmAction('从作品夹删除', '删除「' + doc.name + '」？此操作无法撤销。', '删除', () => {
          try {
            const fresh = library();
            if (JSON.stringify(fresh[i]) !== JSON.stringify(doc)) throw Error();
            fresh.splice(i, 1);
            write(fresh);
            showLibrary();
          } catch {
            toast('作品夹有变化，请重新打开。');
          }
        }),
      );
      $('list').append(item);
    });
  }
  on('library', showLibrary);
  $('import').onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      if (file.size > 1000000) throw Error();
      load(Lab.project(JSON.parse(await file.text())));
    } catch {
      $('state').textContent = '这份文件无法读取。请选择小于 1 MB 的 Ripple Lab 作品 JSON。';
    }
  };
  window.addEventListener('beforeunload', (e) => {
    if ((!example && dirty) || recording?.points.length) {
      e.preventDefault();
      e.returnValue = true;
    }
  });
  window.addEventListener('hashchange', (e) => {
    if (new URL(e.oldURL).pathname !== location.pathname) return;
    if (!location.hash.startsWith('#patch1=')) return;
    try {
      const patch = Lab.decode(location.hash);
      if (recording) finish();
      load({
        name: '分享的乐器',
        patches: [patch, Lab.defaults(patch.mode)],
        active: 0,
        clip: Lab.demo(),
        example: true,
      });
    } catch {
      toast('乐器链接有误，当前作品已保留。');
    }
  });
  setVolume(volume);
  liveReset();
  refresh();
  frame();
})();
