// Tests for device-refresh/calc.js. Run with: npm test
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const D = require("../device-refresh/calc.js");

const base = { start: 2027, years: 5, inflation: 0, labor: 0, cap: 0 };
const row = (o) => Object.assign({ name: "x", type: "Windows laptop", count: 10, year: 2023, cost: 1000, warranty: 3, cycle: 4 }, o);

test("a cohort is replaced in the year its cycle ends, then again a cycle later", () => {
  const p = D.plan([row({ year: 2023, cycle: 4 })], base);
  assert.equal(p.years[0].units, 10); // 2027
  assert.equal(p.years[0].cost, 10000);
  assert.equal(p.years[4].units, 10); // 2031
  assert.equal(p.total, 20000);
});

test("overdue devices are due in the first year", () => {
  const p = D.plan([row({ year: 2018, cycle: 4 })], base);
  assert.equal(p.years[0].units, 10);
});

test("inflation and labor raise later years", () => {
  const p = D.plan([row({ year: 2024, cycle: 4 })], Object.assign({}, base, { inflation: 0.1, labor: 100 }));
  // due 2028, one year of inflation: 1000 * 1.1 + 100
  assert.equal(Math.round(p.years[1].cost), 12000);
});

test("a budget cap defers the newest due devices and counts backlog", () => {
  const fleet = [row({ year: 2022, count: 10 }), row({ year: 2023, count: 10 })];
  const p = D.plan(fleet, Object.assign({}, base, { cap: 15000 }));
  // 2027: 20 due, budget fits 15, oldest first, 5 roll over
  assert.equal(p.years[0].units, 15);
  assert.equal(p.years[0].backlog, 5);
  assert.equal(p.years[1].units, 5);
  assert.equal(p.years[1].backlog, 0);
});

test("out-of-warranty counts devices past warranty after the year's refresh", () => {
  const p = D.plan([row({ year: 2024, warranty: 3, cycle: 5 })], base);
  // 2027: bought 2024 + 3 = 2027, out of warranty, not yet due (cycle 5)
  assert.equal(p.years[0].outOfWarranty, 10);
  assert.equal(p.years[0].units, 0);
});

test("level budget clears the backlog and is no larger than the peak year", () => {
  const p = D.plan(D.DEMO, base);
  const flat = D.levelBudget(D.DEMO, base, 5000);
  assert.ok(flat > 0);
  assert.ok(flat <= Math.ceil(p.peak.cost / 5000) * 5000);
  assert.equal(D.plan(D.DEMO, Object.assign({}, base, { cap: flat })).backlogEnd, 0);
  assert.ok(D.plan(D.DEMO, Object.assign({}, base, { cap: flat - 5000 })).backlogEnd > 0);
});

test("clean clamps bad input", () => {
  const c = D.clean({ count: -5, year: "abc", cost: "x", cycle: 0, type: "Toaster" });
  assert.equal(c.count, 0);
  assert.equal(c.year, 2024);
  assert.equal(c.cycle, 1);
  assert.equal(c.type, "Other");
});

test("age profile splits covered and expired", () => {
  const a = D.ageProfile([row({ year: 2025, count: 4 }), row({ year: 2022, count: 6 })], 2027);
  assert.deepEqual(a.map((r) => r.age), [2, 5]);
  assert.equal(a[0].covered, 4);
  assert.equal(a[1].expired, 6);
  assert.equal(a[1].pastCycle, 6);
});
