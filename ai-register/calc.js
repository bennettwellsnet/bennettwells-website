/*
 * AI Tool Governance Register: the rules.
 * Pure functions, no DOM. Exposed as window.AIRegister (and module.exports for tests).
 *
 * Each tool gets a risk score from the controls it lacks, weighted by the most
 * sensitive data people may put into it. Status, usage and review dates turn
 * that into findings: risky approvals, shadow use, idle seats, stale reviews.
 */
(function (root) {
  "use strict";

  var STATUSES = ["Approved", "Approved with limits", "Under review", "Blocked"];
  var DATA = ["Public", "Internal", "Confidential", "Regulated"];
  var WEIGHT = { Public: 0.5, Internal: 1, Confidential: 1.35, Regulated: 1.7 };

  // Missing control -> points. Training on your data is the biggest one.
  var CONTROLS = [
    { id: "noTraining", label: "Does not train on our data", gap: "may train on our data", points: 25 },
    { id: "dpa", label: "Data processing agreement signed", gap: "no data processing agreement", points: 20 },
    { id: "sso", label: "Single sign-on and MFA", gap: "no single sign-on", points: 15 },
    { id: "retention", label: "Retention can be set or turned off", gap: "no retention control", points: 10 },
    { id: "audit", label: "Admin audit log", gap: "no audit log", points: 10 },
    { id: "residency", label: "Data stays in approved regions", gap: "data may leave approved regions", points: 8 },
    { id: "admin", label: "Admin can control who uses it", gap: "no control over who uses it", points: 7 }
  ];

  var DEMO = [
    { name: "Chat assistant, enterprise plan", use: "Drafting, research, analysis", status: "Approved", data: "Confidential", seats: 150, price: 30, active: 118, owner: "IT", review: "2027-03-01",
      noTraining: true, dpa: true, sso: true, retention: true, audit: true, residency: true, admin: true },
    { name: "Office suite copilot", use: "Email, documents, meetings", status: "Approved", data: "Confidential", seats: 150, price: 30, active: 71, owner: "IT", review: "2026-11-15",
      noTraining: true, dpa: true, sso: true, retention: true, audit: true, residency: true, admin: true },
    { name: "Code assistant", use: "Internal scripts and automation", status: "Approved with limits", data: "Internal", seats: 25, price: 19, active: 22, owner: "Engineering", review: "2027-02-01",
      noTraining: true, dpa: true, sso: true, retention: false, audit: true, residency: true, admin: true },
    { name: "Meeting note-taker", use: "Call transcripts and summaries", status: "Under review", data: "Confidential", seats: 0, price: 0, active: 40, owner: "Sales", review: "2026-12-01",
      noTraining: false, dpa: false, sso: false, retention: true, audit: false, residency: false, admin: false },
    { name: "Chat assistant, free consumer app", use: "Personal accounts", status: "Blocked", data: "Public", seats: 0, price: 0, active: 35, owner: "IT", review: "2027-06-01",
      noTraining: false, dpa: false, sso: false, retention: false, audit: false, residency: false, admin: false },
    { name: "Image generator", use: "Marketing concepts", status: "Approved with limits", data: "Public", seats: 10, price: 20, active: 4, owner: "Marketing", review: "2027-01-15",
      noTraining: true, dpa: true, sso: false, retention: false, audit: false, residency: true, admin: true },
    { name: "Browser AI extension", use: "Page summaries", status: "Under review", data: "Internal", seats: 0, price: 0, active: 12, owner: "IT", review: "2027-01-10",
      noTraining: false, dpa: false, sso: false, retention: false, audit: false, residency: false, admin: true },
    { name: "Clinical documentation assistant", use: "Notes with patient data", status: "Approved with limits", data: "Regulated", seats: 20, price: 99, active: 17, owner: "Operations", review: "2027-04-01",
      noTraining: true, dpa: true, sso: true, retention: true, audit: true, residency: true, admin: false }
  ];

  function clean(r) {
    var n = function (v, lo, hi, d) { v = Number(v); if (!isFinite(v)) v = d; return Math.min(hi, Math.max(lo, v)); };
    var out = {
      name: String(r.name || "AI tool").slice(0, 80),
      use: String(r.use || "").slice(0, 120),
      status: STATUSES.indexOf(r.status) >= 0 ? r.status : "Under review",
      data: DATA.indexOf(r.data) >= 0 ? r.data : "Internal",
      seats: Math.round(n(r.seats, 0, 1e6, 0)),
      price: n(r.price, 0, 100000, 0),
      active: Math.round(n(r.active, 0, 1e6, 0)),
      owner: String(r.owner || "").slice(0, 40),
      review: /^\d{4}-\d{2}-\d{2}$/.test(r.review || "") ? r.review : ""
    };
    CONTROLS.forEach(function (c) { out[c.id] = !!r[c.id]; });
    return out;
  }

  function score(r) {
    var missing = CONTROLS.filter(function (c) { return !r[c.id]; });
    var raw = missing.reduce(function (a, c) { return a + c.points; }, 0);
    var s = Math.min(100, Math.round(raw * WEIGHT[r.data]));
    return { score: s, level: s >= 50 ? "High" : s >= 25 ? "Medium" : "Low", missing: missing };
  }

  function assess(r0, today) {
    var r = clean(r0);
    var sc = score(r);
    var findings = [];
    var approved = r.status === "Approved" || r.status === "Approved with limits";
    if (approved && sc.level === "High") findings.push({ kind: "bad", text: "Approved but high risk" });
    if (r.status === "Approved" && r.data === "Regulated" && sc.missing.length) findings.push({ kind: "bad", text: "Regulated data without every control" });
    if (r.status === "Blocked" && r.active > 0) findings.push({ kind: "bad", text: "Blocked but in use (" + r.active + ")" });
    if (r.status === "Under review" && r.active > 0) findings.push({ kind: "warn", text: "In use before approval (" + r.active + ")" });
    if (r.seats > 0 && r.active / r.seats < 0.6) findings.push({ kind: "warn", text: "Low adoption" });
    if (r.seats > 0 && r.active > r.seats) findings.push({ kind: "warn", text: "More users than seats" });
    var reviewDue = r.review ? Date.parse(r.review + "T00:00:00Z") < today : true;
    if (reviewDue) findings.push({ kind: "warn", text: r.review ? "Review overdue" : "No review date" });
    var annual = r.seats * r.price * 12;
    return {
      row: r, score: sc.score, level: sc.level, missing: sc.missing, findings: findings, approved: approved,
      shadow: (r.status === "Blocked" || r.status === "Under review") && r.active > 0,
      adoption: r.seats ? Math.min(1, r.active / r.seats) : null,
      annual: annual, idleCost: r.seats > r.active ? (r.seats - r.active) * r.price * 12 : 0,
      costPerActive: r.active && annual ? annual / Math.min(r.active, r.seats || r.active) : null,
      reviewDue: reviewDue
    };
  }

  function register(rows, today) {
    var items = rows.map(function (r) { return assess(r, today); });
    var sum = function (f) { return items.reduce(function (a, x) { return a + f(x); }, 0); };
    var licensed = items.filter(function (x) { return x.row.seats > 0; });
    return {
      items: items,
      ranked: items.slice().sort(function (a, b) { return b.score - a.score; }),
      approved: items.filter(function (x) { return x.approved; }).length,
      high: items.filter(function (x) { return x.level === "High"; }).length,
      shadowUsers: sum(function (x) { return x.shadow ? x.row.active : 0; }),
      shadowTools: items.filter(function (x) { return x.shadow; }).length,
      annual: sum(function (x) { return x.annual; }),
      idleCost: sum(function (x) { return x.idleCost; }),
      adoption: licensed.length ? sum(function (x) { return x.row.seats ? Math.min(x.row.active, x.row.seats) : 0; }) / sum(function (x) { return x.row.seats; }) : null,
      reviewsDue: items.filter(function (x) { return x.reviewDue; }).length,
      findings: sum(function (x) { return x.findings.length; })
    };
  }

  var api = { STATUSES: STATUSES, DATA: DATA, CONTROLS: CONTROLS, WEIGHT: WEIGHT, DEMO: DEMO, clean: clean, score: score, assess: assess, register: register };
  root.AIRegister = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
