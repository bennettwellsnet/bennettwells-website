// Tests for downtime-cost/calc.js. Run with: npm test
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../downtime-cost/calc.js");

const sys = (o) => Object.assign({ name: "x", users: 100, impact: 50, revenue: 0, rto: 4, rpo: 1, actual: 4, incidents: 1, dataLoss: 0, drSpend: 0 }, o);

test("cost per hour adds lost productivity and revenue", () => {
  const a = C.analyze(sys({ users: 100, impact: 50, revenue: 2000 }), { rate: 60 });
  assert.equal(a.perHour, 100 * 60 * 0.5 + 2000);
});

test("tiers follow cost per hour", () => {
  assert.equal(C.tierFor(60000).id, 1);
  assert.equal(C.tierFor(10000).id, 2);
  assert.equal(C.tierFor(999).id, 4);
});

test("yearly loss uses real recovery time, data loss and frequency", () => {
  const a = C.analyze(sys({ users: 0, revenue: 1000, actual: 5, rpo: 2, dataLoss: 300, incidents: 2 }), { rate: 0 });
  assert.equal(a.perIncident, 1000 * 5 + 300 * 2);
  assert.equal(a.annualLoss, 2 * 5600);
});

test("savings come from meeting the tier target", () => {
  // 12,000/hr is tier 2: 4 hour RTO, 1 hour RPO
  const a = C.analyze(sys({ users: 0, revenue: 12000, actual: 10, rpo: 1, incidents: 1 }), { rate: 0 });
  assert.equal(a.tier.id, 2);
  assert.equal(a.savings, 12000 * 6);
  assert.ok(a.tierGap);
});

test("own RTO miss is flagged with the gap", () => {
  const a = C.analyze(sys({ rto: 2, actual: 5 }), { rate: 50 });
  assert.equal(a.meetsOwnRto, false);
  assert.equal(a.rtoGap, 3);
});

test("spend call flags heavy over-spend", () => {
  const a = C.analyze(sys({ users: 0, revenue: 1000, actual: 1, incidents: 1, drSpend: 50000 }), { rate: 0 });
  assert.equal(a.spendCall, "over");
});

test("portfolio ranks by yearly loss", () => {
  const p = C.portfolio(C.DEMO, { rate: 55 });
  for (let i = 1; i < p.ranked.length; i++) assert.ok(p.ranked[i - 1].annualLoss >= p.ranked[i].annualLoss);
  assert.ok(p.annualLoss > 0);
});

test("dependencies widen the blast radius and block faster recovery", () => {
  const rows = [
    sys({ name: "Identity", users: 0, revenue: 1000, actual: 6, rto: 1 }),
    sys({ name: "Portal", users: 0, revenue: 5000, actual: 2, rto: 2, deps: "identity" }),
    sys({ name: "Reports", users: 0, revenue: 100, actual: 1, rto: 4, deps: "Portal, Nope" })
  ];
  const p = C.portfolio(rows, { rate: 0, today: Date.parse("2027-01-01") });
  const id = p.items[0], portal = p.items[1], rep = p.items[2];
  assert.equal(id.blastPerHour, 1000 + 5000 + 100);
  assert.equal(portal.blastPerHour, 5100);
  assert.equal(portal.blockedBy, id); // identity takes 6h, portal promises 2h
  assert.equal(rep.blockedBy, id);    // through the portal
  assert.deepEqual(rep.unknownDeps, ["Nope"]);
  assert.equal(p.blocked, 2);
  assert.equal(p.widest, id);
});

test("restore tests older than a year are stale", () => {
  const p = C.portfolio([sys({ tested: "2025-06-01" }), sys({ tested: "2026-10-01" }), sys({})], { rate: 50, today: Date.parse("2027-01-01") });
  assert.deepEqual(p.items.map((x) => x.testStale), [true, false, true]);
  assert.equal(p.stale, 2);
});
