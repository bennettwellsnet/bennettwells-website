// Tests for desk-staffing/calc.js. Run with: npm test
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const S = require("../desk-staffing/calc.js");

test("Erlang C matches a textbook case", () => {
  // 10 erlangs, 12 agents: wait probability about 0.449
  assert.ok(Math.abs(S.erlangC(12, 10) - 0.4494) < 0.001);
  assert.equal(S.erlangC(5, 10), 1);
  assert.equal(S.erlangC(3, 0), 0);
});

test("service level rises with agents", () => {
  const a = S.serviceLevel(12, 10, 180, 20), b = S.serviceLevel(14, 10, 180, 20);
  assert.ok(b > a);
  assert.ok(a > 0 && b < 1);
});

test("agentsFor meets the target and respects occupancy", () => {
  const N = S.agentsFor(10, 180, 20, 0.8, 0.85);
  assert.ok(S.serviceLevel(N, 10, 180, 20) >= 0.8);
  assert.ok(10 / N <= 0.85);
  assert.ok(S.serviceLevel(N - 1, 10, 180, 20) < 0.8 || 10 / (N - 1) > 0.85);
});

test("no volume needs no one", () => {
  const p = S.plan({ phone: { volume: 0 }, chat: { volume: 0 }, tickets: { volume: 0 }, days: 5, hours: 8 });
  assert.ok(p.fte === 0);
  assert.equal(p.floorPeak, 0);
});

test("tickets scale with workload and shrinkage", () => {
  const base = { days: 5, hours: 8, shrinkage: 0, fteHours: 40, phone: { volume: 0 }, chat: { volume: 0 }, tickets: { volume: 160, aht: 15 } };
  const p = S.plan(base);
  // 40 hours of work at 85% occupancy needs 1.18 people on shift, so 2 at the busiest hour
  assert.equal(p.floorPeak, 2);
  assert.equal(p.fte, 2);
  const q = S.plan(Object.assign({}, base, { tickets: { volume: 1600, aht: 15 } }));
  const r = S.plan(Object.assign({}, base, { tickets: { volume: 1600, aht: 15 }, shrinkage: 50 }));
  assert.equal(q.fte, 12); // 11.76 by workload, rounded up by the busiest hour
  assert.ok(r.fte > q.fte * 1.9);
});

test("demo plan is sensible", () => {
  const p = S.plan(S.DEMO);
  assert.ok(p.fte > 2 && p.fte < 12);
  assert.ok(p.peak.sl >= 0.8);
  assert.equal(p.gap, p.fteHire - 4);
  assert.ok(S.curve(S.DEMO).length > 0);
});
