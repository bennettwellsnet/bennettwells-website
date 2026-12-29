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

const CSV = require("../it-lab/csv.js");

test("CSV parser handles quotes, BOM and CRLF", () => {
  const rows = CSV.parse('\uFEFFa,b\r\n"x, y","he said ""hi"""\r\n');
  assert.deepEqual(rows, [["a", "b"], ["x, y", 'he said "hi"']]);
  assert.deepEqual(CSV.parse("a;b\n1;2"), [["a", "b"], ["1", "2"]]);
  assert.equal(CSV.date("3/15/2023"), Date.UTC(2023, 2, 15));
  assert.equal(CSV.date("2024-07-01T10:00:00Z"), Date.UTC(2024, 6, 1));
});

test("Intune export becomes cohorts by type and year", () => {
  const text = [
    "Device name,Enrolled date,OS,OS version,Model,Serial number",
    "PC-1,2022-03-01,Windows,10.0.22631,Latitude 5430,A1",
    "PC-2,2022-09-12,Windows,10.0.22631,Latitude 5430,A2",
    "PC-3,2023-01-05,Windows,10.0.22631,OptiPlex 7010,A3",
    "MAC-1,2024-02-01,macOS,14.5,MacBook Pro (14-inch),A4",
    "PHONE,2024-02-01,iOS,17.5,iPhone 15,A5",
    "BAD,,Windows,10,Latitude,A6"
  ].join("\n");
  const r = CSV.records(text);
  const out = D.fromInventory(r.records, r.headers, CSV);
  assert.equal(out.used, 4);
  assert.equal(out.skipped.mobile, 1);
  assert.equal(out.skipped.noDate, 1);
  const by = Object.fromEntries(out.fleet.map((f) => [f.type + f.year, f.count]));
  assert.equal(by["Windows laptop2022"], 2);
  assert.equal(by["Desktop2023"], 1);
  assert.equal(by["Mac laptop2024"], 1);
});

test("Jamf export uses PO date and warranty expiration", () => {
  const text = "Computer Name,Model,Operating System,PO Date,Warranty Expiration\nM1,MacBook Air (M2),macOS 14.4,01/10/2023,01/10/2026\nM2,MacBook Air (M2),macOS 14.4,03/02/2023,03/02/2026";
  const r = CSV.records(text);
  const out = D.fromInventory(r.records, r.headers, CSV);
  assert.equal(out.fleet.length, 1);
  assert.equal(out.fleet[0].count, 2);
  assert.equal(out.fleet[0].warranty, 3);
  assert.equal(out.dateColumn, "PO Date");
});

test("resale credits retired devices at their original price", () => {
  const p = D.plan([row({ year: 2023, count: 10, cost: 1000 })], Object.assign({}, base, { resale: 0.1 }));
  assert.equal(p.years[0].credit, 1000);
  assert.equal(p.years[0].net, 9000);
  assert.equal(p.net, p.total - p.credits);
});

test("longer cycles cost less in the window and leave more out of warranty", () => {
  const c = D.compareCycles(D.DEMO, base, [-1, 0, 1]);
  assert.equal(c.length, 3);
  assert.ok(c[0].total > c[2].total);
  assert.ok(c[2].lastOow >= c[0].lastOow);
});

test("lease vs buy compares yearly cost per device", () => {
  const r = D.leaseVsBuy([row({ cost: 1200, cycle: 4, count: 10 })], { resale: 0, leaseRate: 0.03, labor: 0 });
  assert.equal(r.length, 1);
  assert.equal(r[0].buyYear, 300);
  assert.ok(Math.abs(r[0].leaseYear - 432) < 1e-9);
  assert.equal(r[0].cheaper, "Buy");
});
