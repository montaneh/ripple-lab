'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Run the actual browser scripts in the same scope. Only the buffer factory
// and preview source are stand-ins. The sample generation and mixing are real.
class OfflineAudioContext {
  createBuffer(numberOfChannels, length, sampleRate) {
    const data = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
    return { numberOfChannels, length, sampleRate, getChannelData: (i) => data[i] };
  }

  createBufferSource() {
    this.source = {
      connect(node) {
        this.output = node;
      },
      start(when) {
        this.when = when;
      },
    };
    return this.source;
  }
}

const source = ['partner', 'groove', 'rhythm']
  .map((name) => fs.readFileSync(path.join(__dirname, '..', 'next', name + '.js'), 'utf8'))
  .join('\n');
const { Partner, Groove, makeRhythm } = vm.compileFunction(
  "'use strict';\n" + source + '\nreturn { Partner, Groove, makeRhythm };',
  ['window'],
)({ OfflineAudioContext });

function tap(t, lane) {
  return { t, lane, tone: 1, spark: 0.36, power: 0.84 };
}

test('the partner learns two different continuations of the same last note', () => {
  const m = Partner.fresh();
  const a = [tap(0, 0), tap(0.3, 1)];
  const b = [tap(0, 3), tap(0.3, 1)];
  for (let i = 0; i < 40; i++) {
    Partner.learn(m, a, tap(0.6, 2));
    Partner.learn(m, b, tap(0.6, 0));
  }
  assert.equal(m.n, 80);
  assert.ok(m.gaps[1] > 20);
  const random = Partner.rng(17);
  const count = (history, lane, explore) =>
    Array.from({ length: 200 }, () => Partner.predict(m, history, random, explore)).filter(
      (x) => x === lane,
    ).length;
  assert.ok(count(a, 2, false) > 125);
  assert.ok(count(b, 0, false) > 125);
  assert.ok(count(a, 2, true) < 40);
  const before = structuredClone(m);
  Partner.learn(m, a, tap(5, 3));
  assert.deepEqual(m.transitions.slice(1), before.transitions.slice(1));
  assert.deepEqual(m.gaps, before.gaps);
  assert.equal(Partner.fresh().n, 0);
});

test('favorite sounds are chosen more often and an excluded sound never returns', () => {
  const m = Partner.fresh(),
    r = Partner.rng(903);
  for (let i = 0; i < 20; i++) {
    Partner.favor(m, 2, true);
    Partner.favor(m, 0, false);
  }
  const choices = Array.from({ length: 250 }, () => Partner.choose(m, r));
  assert.ok(choices.filter((tone) => tone === 2).length > 140);
  assert.ok(new Set(choices).size > 1);
  for (let i = 0; i < 100; i++) assert.notEqual(Partner.choose(m, r, 2), 2);
});

test('echo, variation and silence respect one-bar timing and the end of the song', () => {
  const m = Partner.fresh(),
    note = tap(1.013, 2);
  const answer = (variant, curiosity, t = note.t, seed = 14) =>
    Partner.answer(m, [], { ...note, t }, variant, curiosity, seed);
  assert.deepEqual(answer('off', 1), []);
  assert.deepEqual(answer('echo', 1), [{ ...note, reply: true, t: 3.413 }]);
  const ordinary = answer('change', 0),
    curious = answer('change', 1);
  assert.equal(ordinary[0].tone, note.tone);
  assert.notEqual(curious[0].tone, note.tone);
  assert.deepEqual(curious, answer('change', 1));
  for (let i = 0; i < 100; i++) {
    const reply = answer('change', 1, 54 + i / 20, i);
    assert.ok(reply.every((n) => n.reply && n.t >= 56.4 && n.t < 57.6));
  }
  assert.deepEqual(answer('echo', 1, 55.2), []);
  assert.deepEqual(Partner.phrase(m, 57.6, 3, 0, 0.5, 0.8), []);
});

test('listening extracts accents and brightness and rejects empty or too-short input', () => {
  const rate = 8000,
    step = rate * 0.15;
  const samples = new Float32Array(16 * step + 500);
  for (const k of [0, 4, 9]) samples.fill(0.5, 500 + k * step, 500 + k * step + 60);
  const profile = Partner.listen(samples, rate);
  assert.deepEqual(Object.keys(profile).sort(), ['accents', 'spark']);
  assert.deepEqual(
    profile.accents,
    Array.from({ length: 16 }, (_, i) => +[0, 4, 9].includes(i)),
  );
  const bright = samples.map((x, i) => (i % 2 ? -x : x));
  assert.ok(Partner.listen(bright, rate).spark > profile.spark);
  assert.throws(() => Partner.listen(new Float32Array(rate), rate));
  assert.throws(() => Partner.listen(samples.slice(0, 1000), rate));
  const phrase = Partner.phrase(Partner.fresh(), 0, 7, 2, profile.spark, 0.5, [], profile.accents);
  assert.deepEqual(
    phrase.map((n) => n.t),
    [0, 0.6, 0.9, 1.35, 1.8],
  );
  assert.ok(phrase.every((n) => n.t < 2.4 && n.tone === 2 && n.lead && n.reply));
});

test('a take becomes a reproducible call and answer with a closing downbeat', () => {
  const take = [{ ...tap(2.46, 3), reply: true }, tap(0.04, 2), tap(0.63, 1)];
  const before = structuredClone(take);
  const score = Partner.arrange(take, 947);
  assert.deepEqual(take, before);
  assert.deepEqual(score, Partner.arrange(take, 947));
  assert.deepEqual(Partner.arrange([], 8), []);
  assert.deepEqual(
    score.slice(0, 3).map((n) => [n.t, n.lane]),
    [
      [0.04, 2],
      [0.63, 1],
      [2.46, 3],
    ],
  );
  assert.equal(score.at(-1).t, 57.6);
  assert.equal(score.at(-1).lane, 0);
  assert.ok(score.every((n, i) => n.t >= 0 && n.t < 58.8 && (!i || n.t >= score[i - 1].t)));
  assert.ok(score.every((n) => n.spark >= 0 && n.spark <= 1 && n.power > 0 && n.power <= 1));
  assert.ok(score.filter((n) => n.t >= 28.8 && n.t < 38.4).every((n) => n.shift === -1));
});

test('a dense take yields a playable four-lane chart and each target scores once', () => {
  const take = Array.from({ length: 384 }, (_, i) => tap(i * 0.15, i % 4));
  take.push(tap(-1, 1), tap(57.6, 3), tap(1, 4), tap(NaN, 0), null);
  const game = makeRhythm(take);
  assert.ok(game.stats().custom > 80);
  assert.equal(game.chart[0].t, 0);
  game.chart.forEach(({ t, lane }, i) => {
    assert.ok(t >= 0 && t < 57.6 && lane >= 0 && lane <= 3);
    if (i) {
      const prev = game.chart[i - 1];
      assert.ok(t - prev.t >= 0.3 - 1e-8);
      if (t - prev.t < 0.31) assert.ok(Math.abs(lane - prev.lane) < 3);
    }
    assert.equal(game.hit(lane, t).grade, 'perfect');
    assert.equal(game.hit(lane, t).grade, 'empty');
  });
  const stats = game.stats();
  assert.equal(stats.best, stats.total);
  assert.equal(stats.score, 100 * stats.total);
  assert.deepEqual(game.advance(58.8), []);
});

test('the song clock controls judgements, misses and the combo', () => {
  const game = makeRhythm(),
    [a, b, c] = game.chart;
  assert.equal(game.hit(a.lane, a.t - 0.166).grade, 'empty');
  assert.equal(game.hit(a.lane, a.t + 0.085).grade, 'perfect');
  assert.equal(game.hit(b.lane, b.t + 0.165).grade, 'good');
  assert.equal(game.stats().score, 160);
  assert.deepEqual(game.advance(c.t + 0.166), [c]);
  assert.equal(game.stats().best, 2);
  assert.equal(game.stats().combo, 0);
  game.advance(58.8);
  assert.equal(game.stats().miss, game.stats().total - 2);
});

test('the short preview schedules a stereo phrase on the supplied output', () => {
  const ctx = new OfflineAudioContext(),
    output = {};
  Groove.preview(ctx, output, 2.71, 42);
  assert.equal(ctx.source.when, 2.71);
  assert.equal(ctx.source.output, output);
  const { buffer } = ctx.source;
  assert.equal(buffer.numberOfChannels, 2);
  assert.ok(Math.abs(buffer.length / buffer.sampleRate - 1) < 0.1);
  assert.ok(buffer.getChannelData(0).some((sample) => sample > 0.05));
});

test('seeded songs repeat sample-for-sample and leave a stereo decay after 24 bars', async () => {
  const song = await Groove.render(0, 0.45, 0);
  const again = await Groove.render(0, 0.45, 0);
  const other = await Groove.render(2147483647, 0.45, 0);
  assert.equal(song.numberOfChannels, 2);
  assert.equal(song.sampleRate, 44100);
  assert.equal(song.length, Math.round((24 * 2.4 + 1.2) * song.sampleRate));
  const bytes = (audio, channel) => Buffer.from(audio.getChannelData(channel).buffer);
  assert.ok(!bytes(song, 0).equals(bytes(song, 1)));
  assert.ok(!bytes(song, 0).equals(bytes(other, 0)));
  for (const ch of [0, 1]) {
    assert.ok(bytes(song, ch).equals(bytes(again, ch)));
    const data = song.getChannelData(ch);
    const section = 4 * 2.4 * song.sampleRate;
    for (let start = 0; start < data.length; start += section) {
      let energy = 0,
        peak = 0;
      const end = Math.min(start + section, data.length);
      for (let j = start; j < end; j++) {
        energy += data[j] ** 2;
        peak = Math.max(peak, Math.abs(data[j]));
      }
      assert.ok(peak < 1 && energy / (end - start) > 0.0001);
    }
    assert.equal(Math.abs(data.at(-1)), 0);
  }
});
