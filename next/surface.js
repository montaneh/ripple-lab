const demoWords = [
  '有一滴水  仰起了头',
  '从我的手心  落回宇宙',
  '我踩着它留下的光',
  '一步  一步  往上走',
  '让雨倒着下吧',
  '让海在半空开花',
  '我把脚尖踮起来',
  '刚好碰到  你的回答',
  '让雨倒着下吧',
  '我也想试着飞一下',
  '这一拍我唱给你',
  '下一拍  换你啦',
];
let lastLine = -1,
  editLines = [];
function fillWords(v, save = true) {
  words = v.slice();
  editLines.forEach((el, i) => (el.value = words[i]));
  if (save) preserve();
  updateWords(true);
  by('restore').disabled = !priorWords;
  by('example').textContent = words.some(Boolean) ? '换成示例' : '试填一版';
}
for (let i = 0; i < 12; i++) {
  const b = document.createElement('button'),
    row = document.createElement('label'),
    field = document.createElement('input');
  b.textContent = timeLabel(i * LINE);
  b.title = '跳到第 ' + (i + 1) + ' 句';
  b.onclick = (e) => {
    e.preventDefault();
    if (Vocal.active()) return;
    seek(i * LINE);
    if (!playing) start(i * LINE);
  };
  field.type = 'text';
  field.autocomplete = 'off';
  field.maxLength = 28;
  field.setAttribute('aria-label', '第 ' + (i + 1) + ' 句');
  field.placeholder = i ? '第 ' + (i + 1) + ' 句' : '写下第一句…';
  field.oninput = () => {
    words[i] = field.value;
    preserve();
    by('example').textContent = words.some(Boolean) ? '换成示例' : '试填一版';
    updateWords(true);
  };
  field.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      if (i < 11) editLines[i + 1].focus();
      else field.blur();
    }
  };
  field.onpaste = (e) => {
    const txt = e.clipboardData.getData('text');
    if (!txt.includes('\n')) return;
    e.preventDefault();
    priorWords = words.slice();
    let v = words.slice();
    txt
      .trim()
      .split(/\r?\n/)
      .slice(0, 12 - i)
      .forEach((l, j) => (v[i + j] = l.slice(0, 28)));
    fillWords(v);
  };
  editLines.push(field);
  row.append(b, field);
  by('lines').append(row);
}
by('example').onclick = () => {
  priorWords = words.slice();
  fillWords(demoWords);
  tell('已填入示例歌词，可以改写或撤销替换');
};
by('restore').onclick = () => {
  const old = priorWords;
  priorWords = null;
  fillWords(old);
};
by('wipe').onclick = () => {
  priorWords = words.slice();
  fillWords(Array(12).fill(''));
};
by('loop').onclick = () => {
  loopLine = loopLine >= 0 ? -1 : lineAt(clock());
  by('loop').setAttribute('aria-pressed', String(loopLine >= 0));
  if (loopLine >= 0) start(loopLine * LINE);
};
function updateWords(force = false) {
  if (mode !== 'sing') return;
  const i = lineAt(clock());
  if (i === lastLine && !force) return;
  lastLine = i;
  by('lead').textContent = words[i] || '第 ' + (i + 1) + ' 句 · 跟着旋律哼唱';
  by('sublead').textContent = words[i + 1] || (i === 11 ? '尾声' : '在歌词区写下下一句');
  editLines.forEach((el, j) => el.parentElement.classList.toggle('now', i === j));
  const r = editLines[i].parentElement,
    area = by('lines');
  if (!area.contains(document.activeElement) && playing) {
    let delta = r.getBoundingClientRect().top - area.getBoundingClientRect().top;
    if (delta < 0 || delta > area.clientHeight - r.offsetHeight)
      area.scrollTop += delta - area.clientHeight * 0.31;
  }
}
function updateNotes() {
  syncStudio();
  by('count').textContent = take.length
    ? '已记下 ' + take.length + ' 个音'
    : mode === 'sing'
      ? '器乐伴奏'
      : '弹奏时自动记下';
  by('undo').disabled = !undoList.length;
  by('clear').disabled = !take.length;
}
const shortKeys = matchMedia('(pointer:coarse)').matches;
function uiState() {
  const isGame = mode === 'game',
    singing = mode === 'sing';
  document.body.className = mode;
  for (let id of ['jam', 'dance', 'sing', 'game'])
    by(id).setAttribute('aria-pressed', String(id === mode));
  by('play').innerHTML = ico(playing ? 'pause' : 'play', 23);
  by('play').title = playing ? '暂停' : '播放';
  by('play').setAttribute('aria-label', by('play').title);
  by('rewind').title = isGame ? '重新开始' : '从头播放';
  by('sky').hidden = isGame;
  by('stats').hidden = !isGame;
  by('reply').hidden = isGame || singing;
  by('source').hidden = !isGame;
  by('words').hidden = !singing;
  by('loop').hidden = !singing;
  by('loop').setAttribute('aria-pressed', String(loopLine >= 0));
  by('seek').disabled = isGame;
  by('ready').hidden = !isGame || playing || finished;
  by('result').hidden = !isGame || !finished;
  by('go').lastElementChild.textContent = gameStarted ? '继续游戏' : '开始游戏';
  by('guide').textContent = shortKeys ? '水滴落到光球时，点按光球' : '水滴落到光球时，按下对应的键';
  document.querySelector('.edits').hidden = isGame || singing;
  syncStudio();
  if (isGame) {
    let s = game.stats();
    by('source').textContent = s.custom ? '你的节奏 · ' + s.custom + ' 滴' : '原曲关卡';
    by('hint').textContent =
      '水滴落下时点按对应光球。' +
      (s.custom ? '带菱形的水滴来自你的演奏。' : '合奏时弹一段，就能把你的节奏变成关卡。');
    by('count').textContent = s.total + ' 滴 · 4 轨';
    if (finished) {
      by('rating').textContent =
        s.miss === 0 ? '全连！' : s.perfect > s.total * 0.6 ? '这一拍很稳' : '一曲结束';
      by('points').textContent = s.score + ' 分';
      by('detail').textContent =
        '精准 ' + s.perfect + ' · 命中 ' + s.good + ' · 错过 ' + s.miss + ' · 最高连击 ' + s.best;
    }
  } else {
    updateNotes();
    by('hint').textContent = singing
      ? '每句两小节，可粘贴多行。戴耳机录唱，预备四拍。人声只留在本页，离开前请导出 WAV。'
      : mode === 'dance'
        ? '跟着四拍律动，乐曲会循环。用动作演奏时，镜头里的左右移动会变成音符。'
        : (shortKeys ? '点按或划过水珠。' : '按 A S K L，或在水珠间滑动。') +
          (variant === 'off'
            ? '已关闭乐器回应。'
            : '下一小节，乐器' + (variant === 'echo' ? '会模仿你的演奏。' : '跟着你的节奏变奏。'));
  }
  updateWords(true);
}
by('go').onclick = play;
by('again').onclick = beginGame;
const presses = new Map();
let pendingKeys = [],
  arming = false,
  armTime = 0;
function press(lane, power = 0.9, second = false) {
  if (mode === 'game') {
    if (!playing) {
      play();
      return;
    }
    let delta = clock(),
      g = game.hit(lane, delta);
    if (delta < -0.17) return;
    feedback = g.grade === 'perfect' ? '精准' : g.grade === 'good' ? '命中' : '错拍';
    feedEnd = now() + 0.36;
    flash(lane, g.grade === 'empty' ? 'miss' : 'perfect');
    if (g.grade !== 'empty') note(ctx, amp, { lane }, ctx.currentTime, 0.68);
    return;
  }
  if (mode === 'sing') {
    if (!playing && !Vocal.active()) play();
    return;
  }
  if (!playing) {
    if (arming) {
      flash(lane, 'user');
      pendingKeys.push({ lane, power, second, delay: now() - armTime });
      return;
    }
    arming = true;
    armTime = now();
    flash(lane, 'user');
    start(offset, { lane, power, second }).then(() => {
      if (playing && (mode === 'jam' || mode === 'dance'))
        pendingKeys.forEach((x) => addTouch(x.lane, offset + x.delay, x.power, x.second));
      arming = false;
      pendingKeys = [];
    });
    return;
  }
  addTouch(lane, clock(), power, second);
}
const laneOf = (e) => {
  const r = by('stage').getBoundingClientRect();
  return bound(Math.floor((4 * (e.clientX - r.left)) / r.width), 0, 3);
};
const stage = by('stage');
stage.addEventListener('pointerdown', (e) => {
  if (e.target.closest('#ready,#result') || (e.pointerType === 'mouse' && e.button !== 0)) return;
  e.preventDefault();
  const lane = laneOf(e);
  presses.set(e.pointerId, lane);
  stage.setPointerCapture(e.pointerId);
  press(lane);
});
stage.addEventListener('pointermove', (e) => {
  if (!presses.has(e.pointerId) || mode === 'sing') return;
  let next = laneOf(e);
  if (next !== presses.get(e.pointerId)) {
    presses.set(e.pointerId, next);
    press(next);
  }
});
for (let type of ['pointerup', 'pointercancel', 'lostpointercapture'])
  stage.addEventListener(type, (e) => presses.delete(e.pointerId));
stage.oncontextmenu = (e) => e.preventDefault();
stage.addEventListener(
  'touchend',
  () => {
    if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
  },
  { passive: true },
);
Array.from(by('targets').children).forEach(
  (b, i) =>
    (b.onclick = (e) => {
      if (e.detail === 0) press(i);
    }),
);
document.addEventListener('keydown', (e) => {
  if (
    e.target.matches('input:not([type=range]),textarea') ||
    e.altKey ||
    e.metaKey ||
    e.ctrlKey ||
    document.querySelector('dialog[open]')
  )
    return;
  const secondary = ['z', 'x', 'c', 'v'].indexOf(e.key.toLowerCase());
  let lane = secondary >= 0 ? secondary : keyNames.indexOf(e.key.toLowerCase());
  if (lane >= 0 || (e.code === 'Space' && !e.target.matches('select'))) {
    e.preventDefault();
    if (e.repeat) return;
    if (lane >= 0) press(lane, 0.9, secondary >= 0);
    else play();
  }
});
window.addEventListener('ripple:leave', softPause);
document.addEventListener('visibilitychange', () => {
  if (document.hidden && (playing || starting || Vocal.active())) softPause();
});
function fit(c) {
  let r = c.canvas.getBoundingClientRect(),
    d = Math.min(2, devicePixelRatio || 1);
  const w = Math.round(r.width * d),
    h = Math.round(r.height * d);
  if (w !== c.canvas.width || h !== c.canvas.height) {
    c.canvas.width = w;
    c.canvas.height = h;
  }
  c.setTransform(d, 0, 0, d, 0, 0);
  return [r.width, r.height];
}
function progress(t) {
  const [w, h] = fit(rail),
    q = bound(t / DUR);
  rail.clearRect(0, 0, w, h);
  const n = Math.ceil(w / 4);
  for (let i = 0; i < n; i++) {
    const f = i / n,
      x = w * f,
      k = levels[Math.floor(f * levels.length)] * h * 0.72;
    rail.fillStyle = f <= q ? '#8af1de' : '#486375';
    rail.fillRect(x, (h - k) / 2, 2, k);
  }
  if (mode !== 'game')
    for (const e of take) {
      rail.fillStyle = colors[e.lane];
      rail.fillRect((w * e.t) / DUR, 3 + e.lane * 2, 3, 3);
    }
  rail.fillStyle = '#defffa';
  rail.fillRect(w * q - 1, 3, 2, h - 6);
  if (document.activeElement !== by('seek') || !by('seek').matches(':active'))
    by('seek').value = bound(t, 0, DUR);
  by('time').textContent = timeLabel(t >= DUR ? 59 : t);
}
const scenes = ['水面', '起舞', '涌潮', '呼吸', '回旋', '归潮'];
const put = (id, text) => {
  if (by(id).textContent !== String(text)) by(id).textContent = text;
};
let lastDraw = -10,
  nextProgress = -10;
function animate() {
  requestAnimationFrame(animate);
  if (document.hidden || document.documentElement.hasAttribute('data-lab-away')) return;
  const stamp = now();
  if (!playing && stamp - lastDraw < (reduce ? 0.1 : 0.04)) return;
  lastDraw = stamp;
  let t = clock(),
    isGame = mode === 'game';
  if (playing && loopLine >= 0 && t >= (loopLine + 1) * LINE) {
    runFrom(loopLine * LINE);
    t = loopLine * LINE;
  }
  if (playing && mode === 'dance' && t >= BAR * 24) {
    runFrom(0);
    t = 0;
  }
  if (playing && t >= DUR) {
    if (isGame) {
      game.advance(DUR);
      finished = true;
    }
    const recorded = Vocal.active();
    softPause();
    offset = recorded ? 0 : DUR;
    t = offset;
  }
  if (playing) {
    while (events[cursor] && events[cursor].t <= t) {
      const e = events[cursor++];
      if (t - e.t < 0.19 && !isGame) flash(e.lane, e.reply ? 'reply' : 'user');
    }
    if (t >= 0 && t < 57.6 && !isGame) {
      const beat = Math.floor(t / 0.6);
      if (beat !== lastBeat) {
        lastBeat = beat;
        flash([0, 2, 1, 3, 2, 0, 3, 1][beat % 8], 'song');
      }
    }
  }
  if (isGame) {
    if (playing)
      for (const e of game.advance(t)) {
        flash(e.lane, 'miss');
        feedback = '错过';
        feedEnd = stamp + 0.27;
      }
    let s = game.stats();
    put('score', s.score);
    put('combo', s.combo);
    put(
      'judge',
      finished
        ? ''
        : !playing
          ? gameStarted
            ? '暂停'
            : '准备'
          : t < -0.12
            ? Math.ceil(-t / 0.6)
            : feedEnd > stamp
              ? feedback
              : '',
    );
  } else {
    put('section', scenes[bound(Math.floor(t / 9.6), 0, 5)]);
    Array.from(by('dots').children).forEach((el, i) =>
      el.classList.toggle('active', playing && Math.floor(Math.max(t, 0) / 0.6) % 4 === i),
    );
    if (mode === 'sing') {
      if (Vocal.active() && t < 0) {
        put('lead', '预备 · ' + bound(Math.ceil(-t / 0.6), 1, 4));
        put('sublead', words[0] || '第一句要开始了');
        lastLine = -1;
      } else updateWords();
    } else if (mode === 'dance') {
      put(
        'lead',
        playing
          ? ['一', '二', '三', '四'][Math.floor(Math.max(0, t) / 0.6) % 4] +
              '  ·  ' +
              scenes[bound(Math.floor(t / 9.6), 0, 5)]
          : '起舞暂停',
      );
      put('sublead', Sensors.kind() ? '试着改变身体的节奏' : '重拍落下，跟着光球自由移动');
    } else {
      let ready =
        offset >= DUR
          ? '再来一遍'
          : offset > 0.04
            ? '合奏暂停'
            : arranged
              ? '听听你的 24 小节'
              : take.length
                ? '继续你的合奏'
                : '点亮一颗水珠，开始合奏';
      put('lead', playing ? (feedEnd > stamp ? feedback : '轮到你了') : ready);
      put(
        'sublead',
        !playing
          ? variant === 'off'
            ? '自由弹奏，留下自己的声音'
            : take.length
              ? '播放你的版本，或继续叠加声音'
              : '或点「它先弹」，听到喜欢的就接上'
          : variant === 'off'
            ? '自由弹奏'
            : feedback === '它的乐句' && feedEnd > stamp
              ? '跟着它，或弹出新的节奏'
              : '轻点水珠，或从一颗划向另一颗',
      );
    }
  }
  const [w, h] = fit(ocean);
  activePulses = activePulses.filter((p) => stamp - p.t < 1.26);
  const pulses = activePulses.map((p) => ({ ...p, age: stamp - p.t })),
    flashes = [0, 0, 0, 0];
  for (const p of pulses)
    flashes[p.lane] = Math.max(
      flashes[p.lane],
      Math.exp(-p.age * 6) * (p.who === 'song' ? 0.34 : p.who === 'miss' ? 0.21 : 1),
    );
  paintScene(ocean, w, h, {
    t: stamp,
    beat: Math.max(0, t / 0.6),
    playing,
    game: isGame,
    pulses,
    flashes,
    reduce,
  });
  if (isGame && gameStarted && !finished) game.draw(ocean, w, h, t);
  if (stamp > nextProgress || !playing) {
    progress(t);
    nextProgress = stamp + 0.03;
  }
}
