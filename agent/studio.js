(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const W = RippleWorld,
    F = RippleField,
    M = RippleMind,
    I = RippleInstrument,
    C = RippleCodec;
  const R = C.rate,
    seconds = C.duration,
    clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const icons = {
    case: 'M3 5h18v14H3z M3 6l9 7 9-7',
    love: 'M12 21L4 13C-3 5 7 0 12 7C17 0 27 5 20 13Z',
    signal: 'M2 10v5M7 7v10M12 3v18M17 7v10M22 10v5',
    compass: 'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0 M16.5 7.5l-3 6-6 3 3-6z',
    play: 'M6 4L20 12 6 20Z',
    pause: 'M6 4h4v16H6zM14 4h4v16h-4z',
    back: 'M4 6v5h5M4.5 11a8 8 0 1 1 1 6 M12 7v5l3 2',
    loop: 'M4 11V8Q4 5 7 5H20L17 2M20 5L17 8M20 13V16Q20 19 17 19H4L7 22M4 19L7 16',
    volume: 'M3 9h4l5-4v14l-5-4H3zM16 8q4 4 0 8M19 5q7 7 0 14',
    muted: 'M3 9h4l5-4v14l-5-4H3zM16 9l6 6M16 15l6-6',
    close: 'M5 5l14 14M5 19L19 5',
    save: 'M4 15v5h16v-5M12 3v12m-5-5 5 5 5-5',
    compare: 'M4 8h16l-4-4M20 16H4l4 4',
    listen: 'M3 14v-2a9 9 0 0118 0v2M3 13h4v7H5a2 2 0 01-2-2zM21 13h-4v7h2a2 2 0 002-2z',
  };
  function icon(key, size = 17) {
    return (
      '<svg aria-hidden="true" width="' +
      size +
      '" height="' +
      size +
      '" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" fill="' +
      (['play', 'pause'].includes(key) ? 'currentColor' : 'none') +
      '"><path d="' +
      icons[key] +
      '"/></svg>'
    );
  }
  document.querySelectorAll('[data-icon]').forEach((i) => (i.innerHTML = icon(i.dataset.icon)));
  const keys = "asdfghjkl;'";
  for (const k of keys) {
    const b = document.createElement('kbd');
    b.textContent = k.toUpperCase();
    $('keys').append(b);
  }
  function txt(id, t) {
    if ($(id).textContent !== String(t)) $(id).textContent = t;
  }
  function name(id, t) {
    $(id).title = t;
    $(id).setAttribute('aria-label', t);
  }
  name('discover', '再去探索');
  name('favorite', '喜欢');
  name('save', '导出作品');
  let tipTimer;
  function tip(t) {
    txt('toast', t);
    $('toast').classList.add('on');
    clearTimeout(tipTimer);
    tipTimer = setTimeout(() => $('toast').classList.remove('on'), 3200);
  }
  function status(t) {
    $('status').hidden = !t;
    txt('status', t);
  }
  const key = 'ripple.tide.v1.';
  function load(id) {
    try {
      return JSON.parse(localStorage.getItem(key + id));
    } catch {
      return null;
    }
  }
  function write(id, data) {
    try {
      localStorage.setItem(key + id, JSON.stringify(data));
    } catch {
      document.querySelector('footer span').textContent = '本机存储不可用，请及时导出';
    }
  }
  function safe(p) {
    try {
      return C.check(p);
    } catch {
      return false;
    }
  }
  const idOf = (p) => p.p.seed + '-' + p.o.id;
  let mind = load('mind') || M.init(),
    shelf = (load('shelf') || []).filter(safe),
    prefs = load('prefs') || { likes: {}, samples: 0, gaps: 0, delay: 0.73 },
    current = null,
    alt = false,
    working = false,
    request = 0;
  let song = null,
    peaks = [],
    strikes = [],
    undo = [],
    active = [],
    session = 0,
    lastAt = null;
  let ctx,
    main,
    group,
    source,
    vol = 0.78,
    offset = 0,
    startTime = 0,
    playing = false,
    loop = false,
    answer = true,
    scheduled = new Set(),
    clockTimer;
  const timed = (t) => '0:' + String(Math.floor(clamp(t, 0, seconds))).padStart(2, '0');
  const now = () => performance.now() / 1000;
  const at = () => (playing ? Math.max(0, ctx.currentTime - startTime) : offset);
  const param = () => (alt ? current.other.p : current.p);
  const takeKey = () => 'take.' + idOf(current) + (alt ? '.b' : '');
  function list() {
    const ids = new Set();
    return [...shelf, ...mind.history]
      .filter((p) => safe(p) && !ids.has(idOf(p)) && ids.add(idOf(p)))
      .sort((a, b) => b.created - a.created);
  }
  function keep(p) {
    const id = idOf(p);
    shelf = [p, ...shelf.filter((x) => idOf(x) !== id)].filter(
      (x, i) =>
        i < 50 ||
        prefs.likes[idOf(x)] ||
        load('take.' + idOf(x))?.length ||
        load('take.' + idOf(x) + '.b')?.length,
    );
    write('shelf', shelf);
  }
  function readTake() {
    const arr = load(takeKey());
    strikes = Array.isArray(arr)
      ? arr
          .filter(
            (e) =>
              e &&
              [e.t, e.x, e.y, e.power].every(Number.isFinite) &&
              e.t >= 0 &&
              e.t < seconds &&
              [e.x, e.y, e.power].every((v) => v >= 0 && v <= 1),
          )
          .slice(0, 260)
      : [];
    session = Math.max(0, ...strikes.map((e) => e.group || 0));
    undo = [];
    lastAt = null;
  }
  function rememberTake() {
    write(takeKey(), strikes);
    refreshLedger();
  }
  function refreshLedger() {
    const hands = strikes.filter((e) => !e.reply),
      replies = strikes.length - hands.length;
    txt(
      'take',
      hands.length
        ? '你弹了 ' + hands.length + ' 个音 · 汐回应了 ' + replies + ' 次'
        : '触碰即录，合奏留在本机',
    );
    $('undo').disabled = !undo.length && !strikes.length;
    $('clear').disabled = !strikes.length;
    $('respond').setAttribute('aria-pressed', answer);
    txt('respond', answer ? '汐会接奏' : '独奏');
    txt('together', hands.length ? '这一版有 ' + hands.length + ' 个你的落音' : '给这一版留下一笔');
    const el = $('transfer');
    el.hidden = !hands.length;
    if (hands.length) {
      const notes = hands.sort((a, b) => a.t - b.t);
      const first = notes[0].t;
      const copy = notes
        .filter((n) => n.t - first < 4.799)
        .slice(0, 24)
        .map((n) => [
          +(n.t - first).toFixed(3),
          Math.min(3, Math.floor(n.x * 4)),
          +n.power.toFixed(2),
        ]);
      el.href = '../next/?from=studio#play=' + encodeURIComponent(JSON.stringify(copy));
    }
    const liked = !!prefs.likes[idOf(current)];
    $('favorite').setAttribute('aria-pressed', liked);
    name('favorite', liked ? '取消喜欢' : '喜欢');
    txt('you', '你喜欢过 ' + Object.keys(prefs.likes).length + ' 封来信');
    txt(
      'personal',
      prefs.gaps
        ? '你的落音通常相隔约 ' +
            prefs.delay.toFixed(2) +
            ' 秒。下一次接奏时，我会参考你的速度，给你留出位置。'
        : '每次弹奏都会让我学到你的节奏。喜欢的作品会在来信夹里标记，和我自己的偏好分开。',
    );
  }
  function playerUI() {
    const b = $('play');
    b.disabled = !song;
    const t = playing
      ? '暂停'
      : offset > 0 && offset < seconds
        ? '继续播放'
        : alt
          ? '听备选版'
          : '听这封信';
    name('play', t);
    b.firstElementChild.innerHTML = icon(playing ? 'pause' : 'play', 19);
    b.lastElementChild.textContent = t;
    txt(
      'playing',
      playing
        ? alt
          ? 'ALTERNATE'
          : 'PLAYING'
        : (alt ? '备选版' : '汐的选择') + '　/　' + (alt ? current.other.i : current.choice),
    );
    $('loop').setAttribute('aria-pressed', loop);
    $('compare').setAttribute('aria-pressed', alt);
    $('compare').lastElementChild.textContent = alt ? '回到汐的选择' : '听另一个版本';
  }
  function wake() {
    if (!ctx) {
      ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
      const limit = ctx.createDynamicsCompressor();
      limit.threshold.value = -8;
      limit.ratio.value = 7;
      main = ctx.createGain();
      main.gain.value = vol;
      main.connect(limit);
      limit.connect(ctx.destination);
    }
    if (ctx.state !== 'running') ctx.resume().catch(() => tip('请再点一次播放以唤醒音频'));
  }
  function sound(pair, when, position, gain) {
    const buf = ctx.createBuffer(2, pair[0].length, R);
    buf.getChannelData(0).set(pair[0]);
    buf.getChannelData(1).set(pair[1]);
    const s = ctx.createBufferSource(),
      level = ctx.createGain();
    level.gain.value = gain;
    s.buffer = buf;
    s.connect(level);
    level.connect(group);
    s.start(when, position);
    return s;
  }
  function stop(update = true) {
    if (playing) offset = clamp(at(), 0, seconds);
    playing = false;
    clearInterval(clockTimer);
    scheduled.clear();
    active = [];
    lastAt = null;
    if (group) {
      const old = group;
      old.gain.setTargetAtTime(0, ctx.currentTime, 0.009);
      try {
        source?.stop(ctx.currentTime + 0.045);
      } catch {}
      setTimeout(() => old.disconnect(), 90);
      group = null;
      source = null;
    }
    if (update && current) playerUI();
  }
  function queue() {
    if (!playing) return;
    let t = at();
    for (const n of strikes) {
      if (scheduled.has(n) || n.t > t + 0.165 || n.t < t - 0.18 || n.t < offset - 0.001) continue;
      scheduled.add(n);
      const pair = I.strike(param(), n.x, n.y, n.power, R);
      const playAt = Math.max(startTime + n.t, ctx.currentTime);
      sound(pair, playAt, 0, n.reply ? 0.53 : 0.89);
      active.push({ ...n, born: now() + Math.max(0, playAt - ctx.currentTime) });
    }
  }
  function start(t = offset) {
    if (!song) return;
    try {
      wake();
      stop(false);
      offset = t >= seconds - 0.04 ? 0 : Math.max(t, 0);
      group = ctx.createGain();
      group.connect(main);
      startTime = ctx.currentTime + 0.02 - offset;
      source = sound(song, startTime + offset, offset, 0.7);
      playing = true;
      queue();
      clockTimer = setInterval(queue, 30);
      playerUI();
    } catch {
      stop();
      tip('音频未能启动，请用支持 Web Audio 的浏览器重试。');
    }
  }
  function toggle() {
    if (playing) stop();
    else start();
  }
  $('play').onclick = toggle;
  $('rewind').onclick = () => start(0);
  $('loop').onclick = () => {
    loop = !loop;
    playerUI();
  };
  $('seek').oninput = (e) => {
    const t = Number(e.target.value);
    if (playing) start(t);
    else {
      offset = t;
      playerUI();
    }
  };
  $('mute').onclick = () => {
    vol = vol ? 0 : 0.78;
    if (main) main.gain.setTargetAtTime(vol, ctx.currentTime, 0.01);
    $('mute').firstElementChild.innerHTML = icon(vol ? 'volume' : 'muted');
    name('mute', vol ? '静音' : '打开声音');
  };
  $('respond').onclick = () => {
    answer = !answer;
    refreshLedger();
    tip(answer ? '我会跟着你的下一句接奏' : '接下来的落音不会自动应答');
  };
  function hit(x, y, power = 0.83) {
    if (!current) return;
    if (!playing) start();
    if (!playing) return;
    const t = at();
    if (t > seconds - 0.055) return;
    if (strikes.length >= 254) {
      tip('这一版已录满，请导出或清空合奏');
      return;
    }
    if (version === 'sample') keep(current);
    const n = { x: clamp(x), y: clamp(y), power: clamp(power, 0.14, 1), t, group: ++session };
    if (lastAt !== null && t - lastAt > 0.09 && t - lastAt < 2.4) {
      prefs.gaps++;
      prefs.delay = prefs.delay * 0.85 + 0.15 * (t - lastAt);
    }
    lastAt = t;
    prefs.samples++;
    write('prefs', prefs);
    strikes.push(n);
    if (answer) {
      const p = param(),
        step = p.flux[Math.floor(t / 0.15) % 16],
        novel = step > 0.55;
      const delay = clamp(Math.round((prefs.delay * 0.76 + p.space * 0.48) / 0.15), 2, 9) * 0.15;
      if (t + delay < seconds - 0.04) {
        const pos = novel ? 1 - n.x : n.x + (step > 0.28 ? 0.18 : -0.18);
        strikes.push({
          ...n,
          t: t + delay,
          x: clamp(0.8 * pos + 0.2 * p.drift),
          y: clamp(1 - y * 0.78),
          power: 0.63 + 0.3 * step,
          reply: true,
        });
      }
    }
    queue();
    rememberTake();
  }
  function edit(all) {
    let t = at(),
      was = playing;
    stop(false);
    if (all) {
      undo.push(strikes);
      strikes = [];
    } else if (strikes.length) {
      let id = strikes.at(-1).group;
      strikes = strikes.filter((s) => s.group !== id);
    } else strikes = undo.pop() || [];
    rememberTake();
    if (was) start(t);
    else playerUI();
  }
  $('undo').onclick = () => edit(false);
  $('clear').onclick = () => {
    edit(true);
    tip('合奏已清空，可以撤销。原曲保留');
  };
  const pad = $('sky'),
    pointers = new Map();
  function finger(e) {
    const r = pad.getBoundingClientRect(),
      x = clamp((e.clientX - r.x) / r.width),
      y = clamp((e.clientY - r.y) / r.height),
      lane = Math.min(10, Math.floor(x * 11));
    const old = pointers.get(e.pointerId),
      t = now();
    if (old && (t - old.t < 0.065 || (lane === old.lane && Math.abs(y - old.y) < 0.21))) return;
    pointers.set(e.pointerId, { lane, y, t });
    hit(x, y, e.pointerType === 'pen' ? e.pressure : 0.87);
  }
  pad.onpointerdown = (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    pad.setPointerCapture(e.pointerId);
    finger(e);
  };
  pad.onpointermove = (e) => {
    if (pointers.has(e.pointerId)) finger(e);
  };
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture'])
    pad.addEventListener(ev, (e) => pointers.delete(e.pointerId));
  pad.oncontextmenu = (e) => e.preventDefault();
  document.addEventListener('keydown', (e) => {
    if (
      e.ctrlKey ||
      e.altKey ||
      e.metaKey ||
      e.repeat ||
      $('modal').open ||
      e.target.matches('input')
    )
      return;
    let k = keys.indexOf(e.key.toLowerCase());
    if (k >= 0 && e.key.length === 1) {
      e.preventDefault();
      hit((k + 0.5) / 11, e.shiftKey ? 0.16 : 0.58);
    } else if (e.code === 'Space' && !e.target.matches('button,a')) {
      e.preventDefault();
      toggle();
    }
  });
  window.addEventListener('ripple:leave', () => {
    pointers.clear();
    stop();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && playing) stop();
  });

  function make(tag, text = '', className = '') {
    const node = document.createElement(tag);
    node.textContent = text;
    if (className) node.className = className;
    return node;
  }
  function meters(box, old, next) {
    box.replaceChildren();
    M.dimensions.forEach((k, i) => {
      const line = make('div', '', 'mini'),
        bar = make('div', '', 'bar'),
        prev = make('em'),
        v = make('i');
      v.style.width = next[i] * 100 + '%';
      prev.style.left = old[i] * 100 + '%';
      bar.append(v, prev);
      line.append(
        make('span', k),
        bar,
        make('b', Math.round(old[i] * 100) + ' → ' + Math.round(next[i] * 100)),
      );
      box.append(line);
    });
  }
  const localDate = (t) =>
    new Date(t).toLocaleString('zh-CN', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  const ref = (o) =>
    o.id === 'field' ? F.linkFor(o.key) : W.sources.find((s) => s.id === o.id)?.link;
  function padHint() {
    txt(
      'tip',
      matchMedia('(pointer:coarse), (max-width:900px)').matches
        ? '划过光带 · 左右变音高，上下变音色'
        : '点击或划过光带 · 也可以按右侧对应的键',
    );
  }
  window.addEventListener('resize', padHint);
  let version = 'browser';
  function openPiece(p, kind = 'browser', alternate = false) {
    stop(false);
    current = p;
    version = kind;
    alt = alternate;
    offset = 0;
    const { title, why, invitation } = M.description(p),
      o = p.o;
    song = I.render(param(), R);
    peaks = Array.from({ length: 220 }, (_, j) => {
      let top = 0;
      for (
        let i = Math.floor((j * song[0].length) / 220);
        i < ((j + 1) * song[0].length) / 220;
        i += 4
      )
        top = Math.max(top, Math.abs(song[0][i]));
      return Math.sqrt(top);
    });
    const norm = Math.max(...peaks);
    peaks = peaks.map((v) => v / (norm || 1));
    txt(
      'edition',
      kind === 'sample' ? '汐的示例来信' : kind === 'invite' ? '来自汐的合奏邀请' : '汐的声音来信',
    );
    txt('stamp', 'STUDY / ' + String(p.n).padStart(3, '0'));
    txt('name', title);
    txt('invite', invitation);
    txt('source', o.label + '　·　' + localDate(o.when));
    txt('fact', o.summary);
    txt('map', o.mapping + ' 这 16 个数会改变重音、旋律方向和滑音。');
    txt(
      'date',
      (o.id === 'field' || o.id === 'local' ? '分析于 ' : '观测于 ') +
        new Date(o.when).toLocaleString('zh-CN', { hour12: false }),
    );
    $('official').hidden = !ref(o);
    if (ref(o)) $('official').href = ref(o);
    txt('experiment', '听过 16 个片段，汐选了第 ' + p.choice + ' 个');
    txt('decision', why);
    txt(
      'tasteText',
      '图中是这次选择前后的相对偏好，范围 0–100。' +
        (kind === 'invite' ? '这封信带着寄出时的偏好快照。' : ''),
    );
    meters($('tastePlot'), p.before, p.after);
    readTake();
    refreshLedger();
    playerUI();
    txt('total', list().length);
    padHint();
  }
  $('compare').onclick = () => {
    openPiece(current, version, !alt);
    start(0);
    tip(alt ? '备选版 · 第 ' + current.other.i + ' 个，合奏分开保存' : '回到汐的选择');
  };
  $('favorite').onclick = () => {
    const id = idOf(current);
    if (prefs.likes[id]) delete prefs.likes[id];
    else prefs.likes[id] = true;
    keep(current);
    write('prefs', prefs);
    refreshLedger();
    tip(prefs.likes[id] ? '记下你喜欢的这一封' : '已取消喜欢');
  };
  for (const id of ['origin', 'taste', 'us'])
    $(id + 'Tab').onclick = () => {
      for (const k of ['origin', 'taste', 'us']) {
        $(k).hidden = k !== id;
        $(k + 'Tab').setAttribute('aria-pressed', k === id);
      }
    };
  function modal(title) {
    const b = $('body');
    b.replaceChildren();
    txt('subject', title);
    $('modal').showModal();
    $('modal').scrollTop = 0;
    return b;
  }
  $('close').onclick = () => $('modal').close();
  function option(body, title, sub, handler, end = '↗') {
    const el = make('button', '', 'item'),
      left = make('span', title);
    left.append(make('small', sub));
    el.append(left, make('span', end));
    body.append(el);
    el.onclick = handler;
    return el;
  }
  $('details').onclick = () => {
    const box = modal('同一份素材，两次不同的回答');
    box.append(
      make(
        'p',
        '前两个小节共 4.8 秒。每个候选都合成双声道片段，再测量下方四项声音特征。下表从备选版指向入选版。',
      ),
    );
    const plot = make('div');
    meters(plot, current.other.v, current.ear);
    box.append(plot);
    for (const b of [false, true]) {
      const n = b ? current.other.i : current.choice;
      option(
        box,
        (b ? '备选的声音' : '汐的选择') + '  /  ' + n,
        b ? '与入选版特征距离最远' : '偏好、观测轮廓、声音平衡与新鲜度综合评分最高',
        () => {
          $('modal').close();
          openPiece(current, version, b);
          start(0);
        },
        '▶',
      );
    }
    box.append(make('p', '相对测量值用于比较本轮候选。它们描述音频变化，与人对美的评价并不等同。'));
  };
  $('archive').onclick = () => {
    const b = modal('来信夹'),
      all = list();
    b.append(
      make(
        'p',
        '此浏览器已独立探索 ' +
          mind.round +
          ' 轮，试听 ' +
          mind.round * M.count +
          ' 个候选。收到的邀请和本机探索分开学习。',
      ),
    );
    for (const p of all) {
      const id = idOf(p),
        has = load('take.' + id)?.length || load('take.' + id + '.b')?.length;
      const item = option(
        b,
        (prefs.likes[id] ? '♡ ' : '') + M.description(p).title,
        p.o.label + '　' + localDate(p.created) + (has ? '　已有合奏' : ''),
        () => {
          request++;
          $('modal').close();
          status('');
          openPiece(
            p,
            mind.history.some((h) => idOf(h) === id) ? 'browser' : 'invite',
            !load('take.' + id)?.length && !!load('take.' + id + '.b')?.length,
          );
        },
        id === idOf(current) ? '正在看' : '↗',
      );
      item.setAttribute('aria-pressed', id === idOf(current));
    }
    if (!all.length) b.append(make('p', '收到的第一封新信会出现在这里。'));
  };
  $('about').onclick = () => {
    const b = modal('汐怎样工作？');
    for (const p of [
      '我会主动选一个方向，从旧金山潮位、纽约风速、全球地震、地磁变化和 CC0 录音中找灵感。这些是公开来源，与你的位置无关。',
      '我会把观测变化写成重音和滑音，用模拟琴弦和共鸣体做 16 次试听。偏好会随着自己留下的作品缓慢改变，过于相似的实验会被搁置。',
      '我的偏好、你喜欢的作品和共同演奏的音符分别记录。打开页面时，如果距上次探索已超过六小时，我会尝试一次。页面关闭后，浏览器本身不会继续运行。',
      '从外部打开的邀请带有寄出时的声音参数和偏好快照。你在这里的录音和手势不会传回发件设备。清理浏览器数据可能会丢失本机记忆。',
    ])
      b.append(make('p', p));
    option(b, '给汐听一段声音', '只在本机分析前 24 秒，原音频不上传', () => {
      $('modal').close();
      $('feed').click();
    });
  };
  function download(data, file, type) {
    const a = make('a');
    a.download = file;
    a.href = URL.createObjectURL(new Blob([data], { type }));
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
  $('save').onclick = () => {
    stop();
    const b = modal('带走这封声音来信');
    const title = '汐-' + M.description(current).title.replaceAll(' ', '') + (alt ? '-备选版' : '');
    option(
      b,
      '立体声 WAV',
      strikes.length ? '包含你和汐的 ' + strikes.length + ' 个落音' : '导出当前版本的 19.2 秒作品',
      () => {
        download(C.wav(C.mix(song, strikes, param())), title + '.wav', 'audio/wav');
        $('modal').close();
        tip('已生成 WAV');
      },
      '↓',
    );
    if (current.o.id !== 'local')
      option(b, '复制试听链接', '包含原曲和备选版，不含你的演奏、偏好或其他作品', async () => {
        const link = C.url(current);
        try {
          await navigator.clipboard.writeText(link);
          $('modal').close();
          tip('已复制试听链接');
        } catch {
          const input = make('textarea');
          input.readOnly = true;
          input.value = link;
          b.append(input);
          input.select();
        }
      });
    if (strikes.some((n) => !n.reply))
      option(b, '带去下一拍', '取前两个小节的手势，去编曲、填词或做音游', () => {
        $('transfer').click();
        $('modal').close();
      });
  };
  function incoming(p, token) {
    keep(p);
    txt('total', list().length);
    if (token !== request || playing || $('modal').open) {
      status('有一封新信到了。等你弹完，在来信夹里打开。');
      return;
    }
    status('');
    openPiece(p);
    tip('新来信 · ' + p.o.label);
  }
  function progress(kind, a, n) {
    status(kind === 'source' ? '正在探索 · ' + a : '正在合成和试听 · ' + a + ' / ' + n);
  }
  function busy(flag) {
    working = flag;
    for (const id of ['discover', 'feed']) $(id).disabled = flag;
  }
  async function explore(local = null) {
    if (working) return;
    const token = ++request;
    busy(true);
    try {
      const result = local
        ? await M.study(mind, local, {
            yieldUI: true,
            progress: (i, n) => progress('experiment', i, n),
          })
        : await M.explore(mind, {
            sources: [...W.sources, F.source],
            observe: (id, seen) => (id === 'field' ? F.observe(seen) : W.observe(id)),
            yieldUI: true,
            signal: progress,
          });
      mind = result.state;
      write('mind', mind);
      if (result.piece) incoming(result.piece, token);
      else if (result.reason === 'same') status('这批素材我都听过了。先留着这封信，等下一次变化。');
      else if (result.reason === 'quiet')
        status('试了 16 个片段，和旧作太相近或不够合适。这次我想再等等。');
      else status('暂时没能读取新的观测。当前作品仍可演奏。');
    } catch (e) {
      status('这轮实验没完成。旧作仍在，可以稍后再试。');
      console.warn(e.message);
    } finally {
      busy(false);
    }
  }
  $('discover').onclick = () => {
    if (playing) stop();
    explore();
  };
  $('feed').onclick = () => {
    if (!working) $('file').click();
  };
  $('file').onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file || working) return;
    if (file.size > 20 * 1024 * 1024) {
      tip('请选小于 20 MB 的音频。');
      return;
    }
    stop();
    busy(true);
    try {
      const dc = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, 1, 22050);
      const audio = await dc.decodeAudioData(await file.arrayBuffer());
      const o = C.hearLocal(audio.getChannelData(0), audio.sampleRate);
      busy(false);
      await explore(o);
    } catch (e) {
      busy(false);
      tip(e.message.startsWith('请') ? e.message : '暂时无法分析，请试试 WAV 或 MP3');
    }
  };

  const rail = $('wave'),
    g = rail.getContext('2d'),
    reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  function drawRail(t) {
    const w = rail.clientWidth,
      h = rail.clientHeight,
      d = Math.min(2, window.devicePixelRatio || 1);
    if (rail.width !== Math.round(w * d) || rail.height !== Math.round(h * d)) {
      rail.width = Math.round(w * d);
      rail.height = Math.round(h * d);
    }
    g.setTransform(d, 0, 0, d, 0, 0);
    g.clearRect(0, 0, w, h);
    const f = t / seconds;
    for (let x = 0; x < w; x += 4) {
      const v = peaks[Math.floor((x / w) * peaks.length)] || 0;
      g.fillStyle = x < w * f ? '#92eedf' : '#4e6b85';
      g.fillRect(x, (h * (1 - v * 0.76)) / 2, 2, Math.max(1, v * h * 0.76));
    }
    for (const n of strikes) {
      g.fillStyle = n.reply ? '#d09aff' : '#ffc795';
      g.fillRect((w * n.t) / seconds, n.reply ? h - 5 : 2, 2.8, 3);
    }
    g.fillStyle = '#e5faf8';
    g.fillRect(w * f, 3, 1.7, h - 6);
    txt('time', timed(t));
    if (!$('seek').matches(':active')) $('seek').value = t;
  }
  let last = 0,
    previousFrame = 0;
  function frame() {
    requestAnimationFrame(frame);
    const stamp = now();
    if (
      !current ||
      document.hidden ||
      document.documentElement.hasAttribute('data-lab-away') ||
      stamp - previousFrame < (playing ? 0.019 : reduced ? 0.16 : 0.041)
    )
      return;
    previousFrame = stamp;
    let t = at();
    if (playing && t >= seconds) {
      stop();
      offset = seconds;
      t = seconds;
      if (loop) {
        start(0);
        t = 0;
      }
    }
    const f = t / seconds,
      p = param();
    active = active.filter((a) => stamp - a.born < 1.85);
    const points = active
      .filter((a) => a.born <= stamp)
      .map((a) => ({ ...a, age: stamp - a.born }));
    if (stamp - last > 0.08 || !playing) {
      last = stamp;
      drawRail(t);
      Array.from($('keys').children).forEach((b, i) =>
        b.classList.toggle(
          'on',
          points.some((p) => p.age < 0.2 && Math.min(10, Math.floor(p.x * 11)) === i),
        ),
      );
      const point = points.at(-1);
      txt(
        'playing',
        point && point.age < 0.5
          ? point.reply
            ? '汐在接奏'
            : '你的落音'
          : playing
            ? alt
              ? 'ALTERNATE'
              : 'PLAYING'
            : (alt ? '备选版' : '汐的选择') + '　/　' + (alt ? current.other.i : current.choice),
      );
    }
    RippleVisual.draw(pad, {
      time: stamp,
      phase: f,
      playing,
      energy: playing ? peaks[Math.floor(f * peaks.length)] || 0 : 0,
      flux: p.flux,
      seed: p.seed,
      light: p.light,
      drift: p.drift,
      points,
      reduced,
    });
  }
  function receive() {
    const h = location.hash;
    if (!h.startsWith('#s=')) {
      if (new URLSearchParams(location.search).get('letter') !== '1') return false;
      const first = C.unpack(RippleArrival);
      keep(first);
      openPiece(first, 'invite');
      return true;
    }
    try {
      const p = C.unpack(h.slice(3));
      if (!ref(p.o)) throw Error('来源未知');
      keep(p);
      request++;
      openPiece(p, 'invite');
      status('');
      return true;
    } catch {
      tip('这条邀请无法读取，已回到实验室。');
      return false;
    }
  }
  window.addEventListener('hashchange', (e) => {
    if (new URL(e.oldURL).pathname === location.pathname) receive();
  });
  if (!receive()) {
    const recent = list()[0];
    openPiece(
      recent || C.unpack(RippleArrival),
      recent
        ? mind.history.some((m) => idOf(m) === idOf(recent))
          ? 'browser'
          : 'invite'
        : 'sample',
    );
    if (Date.now() - mind.lastCheck > 21600000 && navigator.onLine) explore();
    else if (!recent) status('离线示例 · 这次测量的日期见下方。');
  }
  frame();
})();
