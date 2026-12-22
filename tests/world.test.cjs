'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('../agent/world.js');
// Node 20.12 installs fetch lazily. Resolve the getter before mocking it.
void globalThis.fetch;
const { sources, observe } = RippleWorld;
const now = Date.UTC(2026, 10, 14, 12);
const series = (fn) => Array.from({ length: 16 }, (_, i) => fn(i));
const iso = (i, minutes) => new Date(now - (15 - i) * minutes * 60000).toISOString();

function feed(t, data) {
  t.mock.method(Date, 'now', () => now);
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    assert.equal(new URL(url).protocol, 'https:');
    assert.equal(opts.credentials, 'omit');
    assert.equal(opts.referrerPolicy, 'no-referrer');
    assert(opts.signal instanceof AbortSignal);
    return Response.json(data);
  });
}

test('quakes sort by event time and revised readings change the key, fetch metadata does not', async (t) => {
  const events = series((i) => ({
    id: 'event' + i,
    properties: { time: Date.parse(iso(i, 45)), mag: 2.5 + i / 4, type: 'earthquake' },
  }));
  const data = { features: [...events].reverse(), metadata: { generated: now } };
  feed(t, data);
  const sample = await observe('quake');
  assert.equal(sample.when, iso(15, 45));
  assert.deepEqual(
    sample.flux,
    series((i) => i / 16),
  );
  data.features.reverse();
  data.metadata.generated += 60000;
  assert.equal((await observe('quake')).key, sample.key);
  events[2].properties.mag = 5;
  assert.notEqual((await observe('quake')).key, sample.key);
  events[2].properties.type = 'quarry blast';
  await assert.rejects(observe('quake'), /不足/);
});

test('tides use the requested station, UTC, preliminary QC and observed range', async (t) => {
  const rows = series((i) => ({
    t: iso(i, 6).slice(0, 16).replace('T', ' '),
    v: String(i / 10),
    q: 'p',
    f: '2,0,0,0',
  }));
  const data = { metadata: { id: '9414290' }, data: rows };
  feed(t, data);
  const sample = await observe('tide');
  assert.equal(sample.when, iso(15, 6));
  assert.equal(sample.flux.at(0), 0);
  assert.equal(sample.flux.at(-1), 1);
  assert.match(sample.summary, /1\.500 米/);
  rows.forEach((row) => (row.v = '0'));
  assert.deepEqual(
    (await observe('tide')).flux,
    series(() => 0.5),
  );
  rows[1].v = '';
  await assert.rejects(observe('tide'), /不足/);
  rows[1].v = '0';
  rows[1].f = '0,1,0,0';
  await assert.rejects(observe('tide'), /不足/);
  data.metadata.id = 'other';
  await assert.rejects(observe('tide'), /站编号/);
});

test('Kp keeps real zeros, rejects missing, duplicate and stale periods', async (t) => {
  const data = series((i) => ({
    time_tag: iso(i, 180).slice(0, 19),
    Kp: i % 10,
    station_count: 8,
  }));
  feed(t, data);
  const sample = await observe('magnet');
  assert.equal(sample.when, iso(15, 180));
  assert.deepEqual(
    sample.flux,
    series((i) => (i % 10) / 9),
  );
  data[0].Kp = null;
  data.push(data[1]);
  await assert.rejects(observe('magnet'), /不足/);
  data[0].Kp = 0;
  Date.now.mock.mockImplementation(() => now + 86400000);
  await assert.rejects(observe('magnet'), /过期/);
});

test('airport measurements are converted to m/s without treating missing wind as calm', async (t) => {
  const features = series((i) => ({
    properties: {
      stationId: 'KJFK',
      timestamp: iso(i, 10),
      windSpeed: { value: 3.6 * i, unitCode: 'wmoUnit:km_h-1', qualityControl: 'V' },
    },
  }));
  feed(t, { features });
  const sample = await observe('wind');
  assert.match(sample.summary, /15\.0 米\/秒/);
  assert.equal(sample.flux[0], 0);
  assert.equal(sample.flux[15], 1);
  assert.equal(sample.flux.length, 16);
  features[0].properties.windSpeed.value = null;
  await assert.rejects(observe('wind'), /不足/);
});

test('unlisted sources, HTTP errors and oversized streams fail without substitute samples', async (t) => {
  assert.equal(sources.length, 4);
  const request = t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 503 }));
  await assert.rejects(observe('__proto__'), /未知/);
  assert.equal(request.mock.callCount(), 0);
  await assert.rejects(observe('magnet'), /503/);
  request.mock.mockImplementation(async () => new Response(' '.repeat(262145)));
  await assert.rejects(observe('magnet'), /过大/);
});
