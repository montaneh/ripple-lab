'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('../agent/field.js');
// Resolve Node 20's lazy accessor before passing fetch to the test runner.
void globalThis.fetch;
const { clips, linkFor, observe } = RippleField;

// File size, PCM offset, sample rate, channels, bytes per sample, frames per excerpt.
const shapes = {
  chickadee: [1161666, 44, 44100, 1, 2, 132300],
  train: [88828426, 1024, 96000, 2, 3, 72000],
  rain: [42295240, 44, 48000, 2, 4, 48000],
  magpie: [3608414, 44, 44100, 1, 2, 132300],
  bell: [97464, 44, 44100, 2, 2, 24255],
};
function partial(data, range = 'bytes 44-264643/1161666') {
  return new Response(data, { status: 206, headers: { 'Content-Range': range } });
}

test('all 13 excerpts use fixed byte ranges and yield the same RMS envelope for signed PCM and float', async (t) => {
  const seen = [];
  assert.equal(clips.length, 13);
  assert.equal(new Set(clips.map((item) => item.key)).size, 13);
  assert.equal(linkFor('https://example.org'), '');
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    const { key, link } = clips[seen.length % clips.length];
    const [, , name, seconds] = key.split('-');
    const [size, offset, rate, channels, bytes, frames] = shapes[name];
    const stride = channels * bytes;
    const start = offset + Number(seconds) * rate * stride;
    const end = start + frames * stride - 1;
    assert(end < size && frames * stride <= 432000);
    assert.equal(new URL(url).origin, 'https://upload.wikimedia.org');
    assert(url.endsWith(link.split('File:')[1]));
    assert.equal(opts.headers.Range, 'bytes=' + start + '-' + end);
    assert.equal(opts.credentials, 'omit');
    assert.equal(opts.referrerPolicy, 'no-referrer');
    assert.equal(opts.redirect, 'error');
    const data = Buffer.alloc(frames * stride);
    for (let i = 0; i < 16; i++) {
      const from = Math.floor((frames * i) / 16) * stride;
      const until = Math.floor((frames * (i + 1)) / 16) * stride;
      for (let j = from; j < until; j += bytes) {
        // Opposite polarities on stereo pairs must not cancel out.
        const v = ((i + 1) / 32) * ((j / bytes) % 2 ? 1 : -1);
        if (bytes === 4) data.writeFloatLE(v, j);
        else data.writeIntLE(v * 2 ** (bytes * 8 - 1), j, bytes);
      }
    }
    return partial(data, 'bytes ' + start + '-' + end + '/' + size);
  });
  for (let i = 0; i <= clips.length; i++) {
    const expected = clips[i % clips.length];
    const data = await observe(seen);
    assert.equal(data.key, expected.key);
    assert.equal(data.id, 'field');
    assert.equal(data.link, linkFor(data.key));
    assert.equal(new URL(data.link).origin, 'https://commons.wikimedia.org');
    assert(data.summary.includes(expected.author) && data.summary.includes('CC0'));
    assert.equal(data.when, new Date(data.when).toISOString());
    assert.deepEqual(
      data.flux,
      Array.from({ length: 16 }, (_, j) => (j + 1) / 16),
    );
    seen.push(data.key);
  }
});

test('rejects full responses, wrong or truncated ranges, excess bytes and silence', async (t) => {
  const request = t.mock.method(globalThis, 'fetch', async () => new Response('full'));
  await assert.rejects(observe(), /不可用/);
  request.mock.mockImplementation(async () => partial('wrong', 'bytes 0-4/1161666'));
  await assert.rejects(observe(), /不可用/);
  request.mock.mockImplementation(async () => partial('short'));
  await assert.rejects(observe(), /不完整/);
  request.mock.mockImplementation(async () => partial(new Uint8Array(264601)));
  await assert.rejects(observe(), /上限/);
  request.mock.mockImplementation(async () => partial(new Uint8Array(264600)));
  await assert.rejects(observe(), /强弱/);
});

test('rate limiting blocks additional requests during the retry interval', async (t) => {
  const request = t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 429 }));
  await assert.rejects(observe(), /限流/);
  await assert.rejects(observe(), /限流/);
  assert.equal(request.mock.callCount(), 1);
});
