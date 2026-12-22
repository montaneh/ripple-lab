// Gesture links contain just relative timing, horizontal lane and strength.
// Stage an imported take without touching the visitor's stored draft.
function readGesture() {
  if (!location.hash.startsWith('#play=')) return null;
  const payload = location.hash.slice(6);
  try {
    history.replaceState({ rippleTake: studioKey }, '', location.pathname + location.search);
  } catch {}
  try {
    if (payload.length > 3600) throw Error();
    const rows = JSON.parse(decodeURIComponent(payload));
    if (!Array.isArray(rows) || !rows.length || rows.length > 24) throw Error();
    return rows.map(([t, lane, power]) => {
      if (
        ![t, lane, power].every(Number.isFinite) ||
        t < 0 ||
        t >= 4.8 ||
        !Number.isInteger(lane) ||
        lane < 0 ||
        lane > 3
      )
        throw Error();
      return { t, lane, power: bound(power, 0.1, 1), tone, spark };
    });
  } catch {
    tell('手势链接不完整，仍可自由合奏');
    return null;
  }
}
const incoming = readGesture();
if (incoming) {
  take = incoming;
  arranged = false;
  preserve();
  tell('带来了 ' + take.length + ' 个音。这是独立副本，可以播放或编曲');
}
function syncStudio() {
  const jam = mode === 'jam',
    sing = mode === 'sing',
    dance = mode === 'dance',
    rec = Vocal.active();
  by('actions').hidden = !jam;
  by('reply').hidden = !jam;
  by('motion').hidden = !dance || !!Sensors.kind();
  by('singTools').hidden = !sing;
  by('record').lastElementChild.textContent = rec ? '停止录音' : voice ? '重录人声' : '录人声';
  by('record').setAttribute('aria-pressed', String(rec));
  by('dropVoice').hidden = !voice || rec;
  by('loop').disabled = rec;
  by('lines')
    .querySelectorAll('button')
    .forEach((b) => (b.disabled = rec));
  by('seek').disabled = mode === 'game' || rec;
  by('like').setAttribute('aria-pressed', String(liked));
  by('like').disabled = !learning || liked;
  by('like').title = learning ? '以后更多尝试这种音色' : '在声音实验中开启学习';
  by('toneLabel').textContent =
    names[tone] + ' · ' + (arranged ? '24 小节' : Math.round(spark * 100) + '% 亮度');
  by('surprise').lastElementChild.textContent = take.some((n) => n.lead)
    ? '换个灵感'
    : take.length
      ? '它来接'
      : '它先弹';
  by('arrange').disabled = !take.length;
  by('arrange').lastChild.textContent = arranged ? '重新编曲' : '编成一首';
}
function rate(yes) {
  if (!learning) return;
  Partner.favor(model, tone, yes);
  remember();
  if (yes) {
    liked = true;
    syncStudio();
    tell('记住了，以后会多试试' + names[tone] + '音色');
  }
}
by('like').onclick = () => rate(true);
function offer(features) {
  const hadLead = take.some((n) => n.lead);
  const justLead = take.length > 0 && take.every((n) => n.lead) && !arranged;
  const nextSeed = dice();
  saveUndo(take, 'remove');
  if (justLead && !liked) rate(false);
  const nextTone =
    features || !hadLead
      ? Partner.choose(mind(), Math.random)
      : Partner.choose(mind(), Math.random, tone);
  tone = nextTone;
  spark = features?.spark ?? 0.17 + Math.random() * 0.77;
  liked = false;
  if (justLead) take = [];
  if (!take.length) track = { seed: nextSeed, tone, density: 0.35 + Math.random() * 0.35 };
  const at = take.length ? Math.ceil((Math.max(0, clock()) + 0.28) / BAR) * BAR : 0;
  const t = at > 55 ? 0 : at;
  const phrase = Partner.phrase(
    mind(),
    t,
    nextSeed,
    tone,
    spark,
    curiosity,
    recent,
    features?.accents,
  );
  if (!phrase.length || take.length > 1190) {
    revise(false);
    tell('先导出作品并清空演奏，再试一次');
    return;
  }
  take = take.concat(phrase);
  live = true;
  nextOffer = t + BAR * 2;
  preserve();
  if (playing && t > 0 && rendering === track) {
    events.splice(cursor, events.length, ...score(events.slice(cursor).concat(phrase)));
    uiState();
  } else start(t);
  syncStudio();
  updateNotes();
}
by('surprise').onclick = () => offer();
by('arrange').onclick = () => {
  if (!take.length) return;
  saveUndo(take, 'remove');
  const nextSeed = dice();
  const hands = take.filter((n) => !n.reply);
  const motifs = hands.length ? hands : take;
  const span = Math.max(...motifs.map((n) => n.t)) - Math.min(...motifs.map((n) => n.t));
  track = {
    seed: nextSeed,
    density: bound((motifs.length / (span + BAR)) * 0.27, 0.24, 0.88),
    tone,
  };
  take = Partner.arrange(take, nextSeed);
  live = false;
  arranged = true;
  recent = [];
  nextOffer = Infinity;
  softPause();
  offset = 0;
  preserve();
  start(0);
  tell('24 小节已完成。点起舞、填词跟唱或音游，接着玩这首曲子');
};
const toneButtons = Array.from(by('tones').children);
function settings() {
  toneButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(i === tone)));
  by('spark').value = Math.round(spark * 100);
  by('curiosity').value = Math.round(curiosity * 100);
  by('odds').textContent = by('curiosity').value + '%';
  by('learn').checked = learning;
  by('initiative').checked = initiative;
  by('memory').textContent =
    '听过 ' + model.n + ' 个音 · ' + names.map((s, i) => s + ' ♥ ' + model.likes[i]).join(' / ');
  by('forget').disabled = !(model.n || model.likes.some(Boolean) || model.passes.some(Boolean));
}
by('settings').onclick = () => {
  if (playing || starting || Vocal.active()) softPause();
  by('listening').textContent = '';
  settings();
  by('lab').showModal();
};
toneButtons.forEach(
  (b, i) =>
    (b.onclick = () => {
      tone = i;
      liked = false;
      settings();
      preserve();
      syncStudio();
      if (!ctx) wake().catch(() => {});
      else ctx.resume().catch(() => {});
      note(ctx, master, { lane: 1, tone, power: 1, spark }, ctx.currentTime + 0.01);
    }),
);
by('curiosity').oninput = (e) => {
  curiosity = +e.target.value / 100;
  by('odds').textContent = e.target.value + '%';
  preserve();
};
by('spark').oninput = (e) => {
  spark = +e.target.value / 100;
  preserve();
  syncStudio();
};
by('initiative').onchange = (e) => {
  initiative = e.target.checked;
  preserve();
};
by('learn').onchange = (e) => {
  learning = e.target.checked;
  write(memKey + '.enabled', learning);
  syncStudio();
};
by('forget').onclick = () => {
  model = Partner.fresh();
  recent = [];
  liked = false;
  write(memKey, model);
  settings();
  syncStudio();
  by('memory').textContent = '学习记录已清除，当前作品已保留';
};
by('listen').onclick = () => by('sample').click();
by('sample').onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  if (file.size > 20 * 1024 * 1024) {
    by('listening').textContent = '请选 20 MB 以内的音频';
    return;
  }
  by('listen').disabled = true;
  by('listening').textContent = '正在本机听这段声音…';
  try {
    await wake();
    const decoder = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(
      1,
      1,
      12000,
    );
    const data = await decoder.decodeAudioData(await file.arrayBuffer());
    if (!by('lab').open || document.hidden) return;
    const features = Partner.listen(data.getChannelData(0), data.sampleRate);
    by('lab').close();
    setMode('jam');
    offer(features);
    tell('听见了你的录音。试着接住这句，再弹一次');
  } catch (err) {
    by('listening').textContent = /[\u4e00-\u9fff]/.test(err.message)
      ? err.message
      : '无法解析这段声音，请尝试 WAV 或 MP3';
  } finally {
    by('listen').disabled = false;
  }
};
const sensorLabels = {
  camera: '镜头 · 从左到右移动身体',
  breath: '吹气 · 对着麦克风轻轻吹气',
  midi: 'MIDI · 弹奏音符或调制轮',
};
function inputStatus(label = '') {
  const el = by('sensorStatus');
  el.hidden = !label;
  el.firstElementChild.textContent = label;
  el.querySelector('meter').value = 0;
  by('motion').hidden = mode !== 'dance' || !!label;
}
async function enableInput(kind) {
  by('lab').close();
  if (mode !== 'dance') setMode('jam');
  if (Vocal.active()) softPause();
  Sensors.stop();
  inputStatus('等待授权…');
  try {
    await Promise.all([
      wake(),
      Sensors.start(
        kind,
        (lane, power) => {
          if (playing && (mode === 'jam' || mode === 'dance')) addTouch(lane, clock(), power);
        },
        (x) => (by('sensorStatus').querySelector('meter').value = x),
        () => inputStatus(),
      ),
    ]);
    if (Sensors.kind() !== kind) return;
    inputStatus(sensorLabels[kind]);
    if (!playing) start();
  } catch (err) {
    if (err.name !== 'AbortError') {
      Sensors.stop();
      inputStatus();
      tell(err.message);
    }
  }
}
for (const kind of Object.keys(sensorLabels)) by(kind).onclick = () => enableInput(kind);
by('motion').onclick = () => enableInput('camera');
by('sensorStop').onclick = () => Sensors.stop();
function finishVoice() {
  if (!Vocal.active()) return;
  const result = Vocal.end();
  if (result && result.duration > 0.08) {
    voice = result;
    offset = 0;
    tell('人声已录好，点播放试听。请在离开前导出 WAV');
  }
}
by('record').onclick = async () => {
  if (Vocal.active()) {
    softPause();
    offset = 0;
    return;
  }
  softPause();
  loopLine = -1;
  offset = 0;
  try {
    const token = requestID;
    const ready = wake(),
      mic = Vocal.arm(ctx);
    uiState();
    await Promise.all([ready, mic]);
    if (token !== requestID || !Vocal.active()) return;
    if (document.hidden) {
      softPause();
      return;
    }
    runFrom(-BAR);
  } catch (e) {
    if (e.name !== 'AbortError') {
      Vocal.cancel();
      tell(e.message);
      uiState();
    }
  }
};
by('dropVoice').onclick = () => {
  softPause();
  voice = null;
  offset = 0;
  uiState();
  tell('已移除本次人声');
};
window.addEventListener('pagehide', () => {
  Sensors.stop();
  Vocal.cancel();
});
