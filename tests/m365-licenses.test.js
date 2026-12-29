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

const CSV = require("../it-lab/csv.js");

test("product names from the usage report are tidied and split", () => {
  assert.equal(M.prettySku("MICROSOFT 365 E3"), "Microsoft 365 E3");
  assert.equal(M.prettySku("Visio Plan 2"), "Visio Plan 2");
  assert.deepEqual(M.splitProducts("MICROSOFT 365 E3+MICROSOFT 365 COPILOT"), ["MICROSOFT 365 E3", "MICROSOFT 365 COPILOT"]);
});

test("active users report fills assigned, active and the inactive list", () => {
  const text = [
    "Report Refresh Date,User Principal Name,Display Name,Is Deleted,Last Activity Date,Assigned Products",
    "2027-01-10,a@x.com,Ann,False,2027-01-09,MICROSOFT 365 E3+MICROSOFT 365 COPILOT",
    "2027-01-10,b@x.com,Bob,False,2026-08-01,MICROSOFT 365 E3",
    "2027-01-10,c@x.com,Cy,False,,MICROSOFT 365 E3+MICROSOFT POWER AUTOMATE FREE",
    "2027-01-10,d@x.com,Dee,True,2027-01-01,MICROSOFT 365 E3",
    "2027-01-10,e@x.com,Eve,False,2027-01-02,VISIO PLAN 2"
  ].join("\n");
  const r = CSV.records(text);
  const existing = [{ sku: "Microsoft 365 E3", price: 36, purchased: 2, assigned: 0, active: 0, downgrade: 0, to: "" }];
  const out = M.fromUsage(r.records, r.headers, CSV, existing);
  const e3 = out.rows.find((x) => x.sku === "Microsoft 365 E3");
  assert.equal(e3.assigned, 3);
  assert.equal(e3.active, 1);
  assert.equal(e3.price, 36);
  assert.equal(e3.purchased, 3); // raised to cover assigned
  assert.deepEqual(out.inactive["Microsoft 365 E3"].map((u) => u.upn).sort(), ["b@x.com", "c@x.com"]);
  assert.ok(out.added.includes("Microsoft 365 Copilot") && out.added.includes("Visio Plan 2"));
  assert.ok(out.skippedFree.length === 1);
  assert.equal(out.reference, "2027-01-10");
});

test("a file without a licenses column is refused", () => {
  const r = CSV.records("Name,Email\nA,a@x.com");
  assert.ok(M.fromUsage(r.records, r.headers, CSV, []).error);
});

test("fresh import keeps only licenses in the file and resets purchased", () => {
  const r = CSV.records("User Principal Name,Last Activity Date,Assigned Products\na@x.com,2027-01-09,MICROSOFT 365 E3");
  const existing = [{ sku: "Microsoft 365 E3", price: 36, purchased: 820, assigned: 790, active: 742, downgrade: 60, to: "Microsoft 365 F3" },
    { sku: "Microsoft 365 F3", price: 8, purchased: 60, assigned: 52, active: 48 }];
  const out = M.fromUsage(r.records, r.headers, CSV, existing, { fresh: true });
  assert.equal(out.rows.length, 1);
  assert.equal(out.rows[0].purchased, 1);
  assert.equal(out.rows[0].price, 36);
  assert.equal(out.rows[0].downgrade, 0);
  assert.equal(out.rows[0].to, "");
});
