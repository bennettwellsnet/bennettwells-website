// Tests for m365-licenses/calc.js. Run with: npm test
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const M = require("../m365-licenses/calc.js");

const lic = (o) => Object.assign({ sku: "A", price: 10, purchased: 100, assigned: 100, active: 100, downgrade: 0, to: "" }, o);

test("unassigned seats beyond the buffer are waste", () => {
  const r = M.analyze([lic({ purchased: 100, assigned: 80, active: 80 })], { buffer: 0.05 });
  // 20 unassigned, 5 kept as buffer
  assert.equal(r.items[0].unassigned, 15);
  assert.equal(r.items[0].saveMonthly, 150);
});

test("assigned but inactive seats are waste", () => {
  const r = M.analyze([lic({ assigned: 100, active: 70 })], { buffer: 0 });
  assert.equal(r.items[0].inactive, 30);
  assert.equal(r.saveAnnual, 30 * 10 * 12);
});

test("downgrades save the price difference", () => {
  const r = M.analyze([lic({ sku: "Big", price: 36, downgrade: 10, to: "Small" }), lic({ sku: "Small", price: 8 })], { buffer: 0 });
  assert.equal(r.items[0].downgrade, 10);
  assert.equal(r.items[0].saveMonthly, 10 * 28);
});

test("a downgrade to a pricier or missing plan saves nothing and is flagged", () => {
  const r = M.analyze([lic({ sku: "Big", price: 10, downgrade: 10, to: "Nope" })], { buffer: 0 });
  assert.equal(r.items[0].downgrade, 0);
  assert.ok(r.items[0].issues.length > 0);
});

test("impossible counts are capped and flagged", () => {
  const r = M.analyze([lic({ purchased: 10, assigned: 20, active: 30 })], { buffer: 0 });
  assert.equal(r.items[0].inactive, 0);
  assert.equal(r.items[0].unassigned, 0);
  assert.equal(r.items[0].issues.length, 2);
});

test("demo totals hang together", () => {
  const r = M.analyze(M.DEMO, { buffer: 0.03 });
  assert.ok(r.saveAnnual > 0 && r.saveAnnual < r.annual);
  for (let i = 1; i < r.ranked.length; i++) assert.ok(r.ranked[i - 1].saveAnnual >= r.ranked[i].saveAnnual);
});
