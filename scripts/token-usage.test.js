// Tests de las cuotas de token-usage.js: node --test scripts/
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { isoWeek, claudeRateSamples, codexWeeklySamples, weeklySegments, creditFlow, resetKey } = require('./token-usage');

const o = { tz: 'UTC', hitPct: 100, nearPct: 90, resetDrop: 10, topupMin: 1000, creditUsd: 0.04, now: Date.parse('2026-10-17T00:00:00Z') };

function logFile(lines) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'token-usage-test-'));
  const f = path.join(dir, 'rate-limits.log');
  fs.writeFileSync(f, lines.join('\n') + '\n');
  return f;
}

test('Claude: un reinicio a mitad de semana abre otro segmento y las sesiones ociosas no lo pisan', () => {
  const f = logFile([
    '2026-10-16T18:00:00Z 20 90 1792303200 1792187400',
    '2026-10-16T19:00:00Z 30 92 1792303200 1792187400',
    '2026-10-16T19:10:00Z 29 91 1792303200 1792187400', // otra sesión, mismo 5 h, un punto atrás
    '2026-10-16T19:32:00Z 42 95 1792303200 1792187400',
    '2026-10-16T19:33:00Z 0 0 1792303200 1792197000', // reinicio: 5 h y semanal a 0
    '2026-10-16T19:44:00Z 3 1 1792303200 1792197000',
    '2026-10-16T19:53:00Z 26 91 1792303200 1792187400', // sesión ociosa con el 5 h viejo
    '2026-10-16T20:00:00Z 6 2 1792303200 1792197000',
    '2026-10-16T21:50:00Z - 91 1792303200 -', // sin 5 h: dato viejo
    '2026-10-16T22:00:00Z 10 3 1792303200 1792197000',
  ]);
  const segs = weeklySegments(claudeRateSamples(f, 0, Infinity), o);
  assert.equal(segs.length, 2);
  assert.equal(segs[0].used_end, 95);
  assert.equal(segs[0].ended_by, 'intra_week_reset');
  assert.equal(segs[0].discarded, 1);
  assert.equal(segs[1].started_by, 'intra_week_reset');
  assert.equal(segs[1].used_end, 3);
  assert.equal(segs[1].discarded, 2);
  assert.equal(segs[1].ended_by, 'open');
});

test('Codex: las muestras en 0 % con reset provisorio no abren semanas', () => {
  const t0 = Date.parse('2026-10-11T13:00:00Z');
  const R = 1792327996;
  const quota = [
    { t: t0, used: 0, resets_at: t0 / 1000 + 7 * 86400 },
    { t: t0 + 3600e3, used: 0, resets_at: t0 / 1000 + 3600 + 7 * 86400 },
    { t: t0 + 7200e3, used: 2, resets_at: R },
    { t: t0 + 9000e3, used: 0, resets_at: t0 / 1000 + 9000 + 7 * 86400 },
    { t: t0 + 10800e3, used: 4, resets_at: R + 2 },
  ];
  const segs = weeklySegments(codexWeeklySamples(quota), o);
  assert.equal(segs.length, 1);
  assert.equal(segs[0].used_start, 2);
  assert.equal(segs[0].used_end, 4);
});

test('Codex: un reset que cae cerca de y media no parte la semana en dos', () => {
  const t0 = Date.parse('2026-10-16T01:00:00Z');
  const quota = [
    { t: t0, used: 34, resets_at: 1792650588 },
    { t: t0 + 60e3, used: 35, resets_at: 1792650601 },
    { t: t0 + 120e3, used: 36, resets_at: 1792650589 },
  ];
  const segs = weeklySegments(codexWeeklySamples(quota), o);
  assert.equal(segs.length, 1);
  assert.equal(segs[0].used_end, 36);
  const key = resetKey();
  assert.equal(key(1792650588), key(1792650601));
  assert.notEqual(key(1792650588), key(1792650588 + 7 * 86400));
});

test('Codex: una semana nueva antes del reset programado cierra la anterior como early_reset', () => {
  const t0 = Date.parse('2026-10-17T01:00:00Z');
  const quota = [
    { t: t0, used: 98, resets_at: 1792650588 },
    { t: t0 + 3600e3, used: 100, resets_at: 1792650588 },
    { t: t0 + 20 * 3600e3, used: 2, resets_at: 1792874442 },
  ];
  const segs = weeklySegments(codexWeeklySamples(quota), { ...o, now: t0 + 21 * 3600e3 });
  assert.equal(segs.length, 2);
  assert.equal(segs[0].ended_by, 'early_reset');
  assert.equal(segs[0].hit_at, t0 + 3600e3);
  assert.equal(segs[1].ended_by, 'open');
});

test('créditos: el ruido de sesiones paralelas no cuenta como recarga y el gasto es neto', () => {
  const t = (h) => Date.parse('2026-09-30T00:00:00Z') + h * 3600e3;
  const readings = [
    { t: t(0), credits: 0 },
    { t: t(1), credits: 62500 },
    { t: t(2), credits: 62400 },
    { t: t(2.1), credits: 62460 }, // sesión paralela con el saldo de hace un rato
    { t: t(3), credits: 62300 },
    { t: t(3.1), credits: 62350 },
    { t: t(4), credits: 60000 },
  ];
  const c = creditFlow(readings, o);
  assert.equal(c.top_ups.length, 1);
  assert.equal(c.top_ups[0].added, 62500);
  assert.equal(c.spent_total, 2500);
  assert.equal(c.spent_in(t(1), t(4)), 2500);
});

test('semana ISO: lunes a domingo y el cambio de año', () => {
  assert.equal(isoWeek('2026-10-12'), '2026-W42');
  assert.equal(isoWeek('2026-10-18'), '2026-W42');
  assert.equal(isoWeek('2026-10-19'), '2026-W43');
  assert.equal(isoWeek('2027-01-01'), '2026-W53');
});
