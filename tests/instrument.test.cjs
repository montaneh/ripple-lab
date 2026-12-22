'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { render, strike } = require('../agent/instrument.js');

const patch = {
  seed: 134,
  light: 0.6,
  space: 0.8,
  motion: 0.53,
  density: 0.5,
  grain: 0.52,
  drift: 0.32,
  flux: Array.from({ length: 16 }, (_, i) => 0.5 + 0.5 * Math.cos(i * 1.4)),
};

function metrics(data) {
  let power = 0,
    edges = 0,
    peak = 0;
  for (let i = 0; i < data.length; i++) {
    power += data[i] ** 2;
    if (i) edges += (data[i] - data[i - 1]) ** 2;
    peak = Math.max(peak, Math.abs(data[i]));
  }
  return { rms: Math.sqrt(power / data.length), edges: edges / power, peak };
}

test('the 8 kHz audition follows the first two bars exactly up to the release', () => {
  const full = render(patch, 8000);
  const quick = render(patch, 8000, true);
  assert.deepEqual(quick, render(patch, 8000, true));
  assert.ok(quick[0].some((x, i) => x !== quick[1][i]));
  for (const ch of [0, 1]) {
    assert.equal(quick[ch].length, 38400);
    assert.deepEqual(quick[ch].subarray(0, 36960), full[ch].subarray(0, 36960));
    assert.ok(metrics(quick[ch]).rms > 0.01);
  }
});

test('the full recording has eight audible bars with headroom and clean ends', () => {
  const recording = render(patch);
  assert.equal(recording.length, 2);
  for (const channel of recording) {
    assert.ok(channel instanceof Float32Array);
    assert.equal(channel.length, 614400);
    assert.equal(Math.abs(channel[0]), 0);
    assert.equal(Math.abs(channel.at(-1)), 0);
    for (let i = 0; i < 8; i++) {
      const { peak, rms } = metrics(channel.subarray(i * 76800, (i + 1) * 76800));
      assert.ok(peak < 0.9 && rms > 0.01);
    }
  }
});

test('reversing the observed contour changes both the phrase and the struck string', () => {
  const reversed = { ...patch, flux: patch.flux.slice().reverse() };
  const difference = (a, b) => metrics(a.map((x, i) => x - b[i])).rms;
  const audition = (p) => render(p, 8000, true)[0];
  const note = (p) => strike(p, 0.4, 0.26, 0.85, 8000)[0];
  assert.ok(difference(audition(patch), audition(reversed)) > 0.01);
  assert.ok(difference(note(patch), note(reversed)) > 0.005);
  assert.ok(difference(audition(patch), audition({ ...patch, seed: 43 })) > 0.01);
});

test('the eleven touch positions ring at D minor pentatonic pitches', () => {
  const scale = [50, 53, 55, 57, 60, 62, 65, 67, 69, 72, 74];
  for (let k = 0; k < scale.length; k++) {
    const [samples] = strike(patch, (k + 0.5) / scale.length, 0.7, 0.8, 8000);
    // Compare the fundamentals after the pitch glide has settled.
    const response = scale.map((n) => {
      const step = (2 * Math.PI * 440 * 2 ** ((n - 69) / 12)) / 8000;
      let re = 0,
        im = 0;
      for (let i = 800; i < 2600; i++) {
        re += samples[i] * Math.cos(i * step);
        im += samples[i] * Math.sin(i * step);
      }
      return re * re + im * im;
    });
    assert.equal(response.indexOf(Math.max(...response)), k);
  }
});

test('higher touches brighten the sound and firmer strikes raise the level', () => {
  const hard = strike(patch, 0.51, 0, 1)[0];
  assert.ok(hard.length >= 32000 && hard.length <= 64000);
  const high = metrics(hard);
  const low = metrics(strike(patch, 0.51, 1, 1)[0]);
  const soft = metrics(strike(patch, 0.51, 0, 0.1)[0]);
  assert.ok(high.edges > low.edges);
  assert.ok(high.rms > soft.rms && high.peak < 0.9);
});
