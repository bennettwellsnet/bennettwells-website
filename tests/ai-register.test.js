// Tests for ai-register/calc.js. Run with: npm test
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const A = require("../ai-register/calc.js");

const all = { noTraining: true, dpa: true, sso: true, retention: true, audit: true, residency: true, admin: true };
const tool = (o) => Object.assign({ name: "T", status: "Approved", data: "Internal", seats: 10, price: 10, active: 10, review: "2099-01-01" }, all, o);
const today = Date.parse("2027-01-01T00:00:00Z");

test("a tool with every control scores zero", () => {
  const a = A.assess(tool({}), today);
  assert.equal(a.score, 0);
  assert.equal(a.level, "Low");
  assert.equal(a.findings.length, 0);
});

test("missing controls add points, weighted by data class", () => {
  const internal = A.assess(tool({ noTraining: false }), today);
  const regulated = A.assess(tool({ noTraining: false, data: "Regulated" }), today);
  assert.equal(internal.score, 25);
  assert.equal(regulated.score, Math.round(25 * 1.7));
});

test("score caps at 100", () => {
  const none = { noTraining: false, dpa: false, sso: false, retention: false, audit: false, residency: false, admin: false };
  assert.equal(A.assess(tool(Object.assign({ data: "Regulated" }, none)), today).score, 100);
});

test("blocked tools in use are shadow use", () => {
  const a = A.assess(tool({ status: "Blocked", seats: 0, active: 12 }), today);
  assert.equal(a.shadow, true);
  assert.ok(a.findings.some((f) => /Blocked but in use/.test(f.text)));
});

test("approved high-risk tools and stale reviews are flagged", () => {
  const a = A.assess(tool({ noTraining: false, dpa: false, sso: false, review: "2026-06-01" }), today);
  assert.equal(a.level, "High");
  assert.ok(a.findings.some((f) => f.text === "Approved but high risk"));
  assert.ok(a.findings.some((f) => f.text === "Review overdue"));
});

test("idle seats are priced", () => {
  const a = A.assess(tool({ seats: 100, active: 40, price: 30 }), today);
  assert.equal(a.idleCost, 60 * 30 * 12);
  assert.ok(a.findings.some((f) => f.text === "Low adoption"));
});

test("demo register has findings", () => {
  const r = A.register(A.DEMO, today);
  assert.ok(r.shadowUsers > 0 && r.high > 0 && r.annual > 0);
  for (let i = 1; i < r.ranked.length; i++) assert.ok(r.ranked[i - 1].score >= r.ranked[i].score);
});

test("questionnaire asks about each missing control", () => {
  const q = A.questionnaire(tool({ noTraining: false, sso: false, data: "Regulated" }));
  assert.ok(/train/i.test(q) && /single sign-on/i.test(q) && /business associate/i.test(q));
  assert.ok(!/data processing agreement that names/.test(q)); // dpa present
});

test("every control maps to NIST AI RMF and ISO/IEC 42001", () => {
  A.CONTROLS.forEach((c) => {
    assert.ok(c.nist.length && c.iso.length && c.question);
    c.nist.forEach((f) => assert.ok(["Govern", "Map", "Measure", "Manage"].includes(f)));
  });
});

test("policy lists tools by status", () => {
  const p = A.policy(A.DEMO, "Acme");
  assert.ok(p.includes("# Acceptable use of AI tools"));
  assert.ok(p.includes("Chat assistant, enterprise plan"));
  assert.ok(/## Not allowed[\s\S]*free consumer/.test(p));
  assert.ok(p.includes("Acme"));
});
