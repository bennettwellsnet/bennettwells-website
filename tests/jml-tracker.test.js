// Tests for jml-tracker/calc.js. Run with: npm test
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const J = require("../jml-tracker/calc.js");

const H = 3600 * 1000;
const eff = "2027-03-01T17:00:00.000Z";
const effMs = Date.parse(eff);
const disable = J.find("Leaver", "l-dis");

test("due time is measured from the effective date", () => {
  assert.equal(J.dueAt({ effective: eff }, disable), effMs + 1 * H);
  assert.equal(J.dueAt({ effective: eff }, J.find("Joiner", "j-hr")), effMs - 120 * H);
});

test("status covers on time, late, overdue and upcoming", () => {
  const due = effMs + H;
  const r = (done) => ({ type: "Leaver", effective: eff, done: done ? { "l-dis": new Date(done).toISOString() } : {} });
  assert.equal(J.status(r(due - 1), disable, due + 10 * H), "on-time");
  assert.equal(J.status(r(due + H), disable, due + 10 * H), "late");
  assert.equal(J.status(r(null), disable, due + H), "overdue");
  assert.equal(J.status(r(null), disable, due - H), "upcoming");
});

test("late access removal is an audit finding", () => {
  const req = { type: "Leaver", effective: eff, done: { "l-dis": new Date(effMs + 5 * H).toISOString() } };
  const rv = J.review(req, effMs + 2 * H);
  assert.equal(rv.critical.length, 1);
  assert.equal(rv.critical[0].def.id, "l-dis");
  assert.equal(Math.round(rv.critical[0].lateBy), 4);
});

test("a joiner fully set up before day one is ready on day one", () => {
  const done = {};
  J.TEMPLATES.Joiner.forEach((t) => { done[t.id] = new Date(effMs - 200 * H).toISOString(); });
  const rv = J.review({ type: "Joiner", effective: eff, done }, effMs + 300 * H);
  assert.equal(rv.finished, true);
  assert.equal(rv.readyHours, 0);
  assert.equal(rv.overall, "closed");
});

test("demo board has a mix of states and findings", () => {
  const now = Date.parse("2027-01-15T12:00:00Z");
  const s = J.summarize(J.demo(now), now);
  assert.ok(s.totals.onTime > 0 && s.totals.late > 0 && s.totals.overdue > 0 && s.totals.upcoming > 0);
  assert.ok(s.findings.length >= 2);
  assert.ok(s.onTimeRate > 0 && s.onTimeRate < 1);
  assert.ok(s.readyOnDayOne > 0 && s.readyOnDayOne < 1);
});

test("custom checklists drive the review", () => {
  const tpls = J.cleanTemplates({ Leaver: [{ id: "x-1", task: "Revoke badge", owner: "Facilities", offset: 2, critical: true }] });
  assert.equal(tpls.Leaver.length, 1);
  assert.equal(tpls.Joiner.length, J.TEMPLATES.Joiner.length); // defaults kept
  const rv = J.review({ type: "Leaver", effective: eff, done: {} }, effMs + 3 * H, tpls);
  assert.equal(rv.tasks.length, 1);
  assert.equal(rv.overdue, 1);
  assert.equal(rv.critical.length, 1);
});

test("cleanTemplates repairs bad input", () => {
  const t = J.cleanTemplates({ Joiner: [{ task: "Do it", owner: "Wizard", offset: "abc" }, { task: "" }] });
  assert.equal(t.Joiner.length, 1);
  assert.equal(t.Joiner[0].owner, "IT");
  assert.equal(t.Joiner[0].offset, 0);
  assert.ok(t.Joiner[0].id);
});

test("trend covers six months and improves in the demo", () => {
  const now = Date.parse("2027-01-15T12:00:00Z");
  const s = J.summarize(J.demo(now), now);
  assert.equal(s.trend.length, 6);
  const rates = s.trend.filter((m) => m.onTimeRate != null).map((m) => m.onTimeRate);
  assert.ok(rates.length >= 5);
  assert.ok(rates[rates.length - 2] >= rates[0]);
});

test("demo plan matches 15% turnover and 18% hiring, with hiring in waves", () => {
  const P = J.DEMO_PLAN;
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  assert.equal(sum(P.leavers), Math.round(P.people * P.turnover));
  assert.equal(sum(P.hires), Math.round(P.people * P.hiring));
  const summer = P.hires[5] + P.hires[6] + P.hires[7], fall = P.hires[9] + P.hires[10] + P.hires[11];
  assert.ok(summer > 2.5 * fall);
  assert.ok(Math.max(...P.leavers) - Math.min(...P.leavers) <= 6); // leavers are steady
  const now = Date.parse("2026-12-29T20:00:00");
  const v = J.volume(J.demo(now), now);
  assert.equal(v.length, 9);
  assert.equal(v[0].Joiner, P.hires[6]); // July
});
