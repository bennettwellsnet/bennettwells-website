/*
 * Downtime Cost and DR Planner: the math.
 * Pure functions, no DOM. Exposed as window.DowntimeCost (and module.exports for tests).
 *
 * For each system: what an hour down costs, what a typical outage costs given
 * how long recovery really takes, the yearly expected loss, and the recovery
 * tier that cost justifies.
 */
(function (root) {
  "use strict";

  // Tier thresholds by cost per hour, with the recovery targets each tier calls for.
  var TIERS = [
    { id: 1, name: "Tier 1", minPerHour: 50000, rto: 1, rpo: 0.25, label: "Mission critical" },
    { id: 2, name: "Tier 2", minPerHour: 10000, rto: 4, rpo: 1, label: "Business critical" },
    { id: 3, name: "Tier 3", minPerHour: 1000, rto: 24, rpo: 24, label: "Important" },
    { id: 4, name: "Tier 4", minPerHour: 0, rto: 72, rpo: 24, label: "Deferrable" }
  ];

  var DEMO = [
    { name: "Identity and SSO (Entra ID)", users: 1000, impact: 40, revenue: 0, rto: 1, rpo: 1, actual: 2, incidents: 0.25, dataLoss: 0, drSpend: 25000, deps: "", tested: "2026-09-15" },
    { name: "Email and Teams (Microsoft 365)", users: 1000, impact: 60, revenue: 0, rto: 4, rpo: 1, actual: 6, incidents: 1, dataLoss: 500, drSpend: 20000, deps: "Identity and SSO (Entra ID)", tested: "2026-06-01" },
    { name: "ERP and finance", users: 120, impact: 90, revenue: 15000, rto: 4, rpo: 1, actual: 10, incidents: 0.5, dataLoss: 8000, drSpend: 45000, deps: "Identity and SSO (Entra ID)", tested: "2025-08-20" },
    { name: "Customer portal", users: 40, impact: 50, revenue: 25000, rto: 2, rpo: 0.5, actual: 3, incidents: 1, dataLoss: 6000, drSpend: 60000, deps: "ERP and finance, Identity and SSO (Entra ID)", tested: "2026-10-02" },
    { name: "CRM", users: 200, impact: 70, revenue: 4000, rto: 8, rpo: 4, actual: 8, incidents: 0.5, dataLoss: 1500, drSpend: 12000, deps: "Identity and SSO (Entra ID)", tested: "2026-03-11" },
    { name: "File shares and SharePoint", users: 1000, impact: 30, revenue: 0, rto: 8, rpo: 4, actual: 12, incidents: 0.5, dataLoss: 800, drSpend: 15000, deps: "Identity and SSO (Entra ID)", tested: "" },
    { name: "VPN and remote access", users: 600, impact: 70, revenue: 0, rto: 4, rpo: 24, actual: 3, incidents: 2, dataLoss: 0, drSpend: 8000, deps: "Identity and SSO (Entra ID)", tested: "2026-11-05" },
    { name: "HR and payroll", users: 30, impact: 80, revenue: 0, rto: 24, rpo: 4, actual: 24, incidents: 0.25, dataLoss: 2000, drSpend: 6000, deps: "Identity and SSO (Entra ID)", tested: "2025-12-01" },
    { name: "Phone system and contact center", users: 150, impact: 80, revenue: 3000, rto: 2, rpo: 24, actual: 4, incidents: 1, dataLoss: 0, drSpend: 10000, deps: "CRM", tested: "2026-07-19" }
  ];

  function clean(r) {
    var n = function (v, lo, hi, d) { v = Number(v); if (!isFinite(v)) v = d; return Math.min(hi, Math.max(lo, v)); };
    return {
      name: String(r.name || "System").slice(0, 80),
      users: Math.round(n(r.users, 0, 1000000, 0)),
      impact: n(r.impact, 0, 100, 50),
      revenue: n(r.revenue, 0, 1e9, 0),
      rto: n(r.rto, 0, 2000, 24),
      rpo: n(r.rpo, 0, 2000, 24),
      actual: n(r.actual, 0, 2000, 24),
      incidents: n(r.incidents, 0, 100, 1),
      dataLoss: n(r.dataLoss, 0, 1e9, 0),
      drSpend: n(r.drSpend, 0, 1e9, 0),
      deps: String(r.deps || "").slice(0, 300),
      tested: /^\d{4}-\d{2}-\d{2}$/.test(r.tested || "") ? r.tested : ""
    };
  }

  function tierFor(perHour) {
    for (var i = 0; i < TIERS.length; i++) if (perHour >= TIERS[i].minPerHour) return TIERS[i];
    return TIERS[TIERS.length - 1];
  }

  /* s: { rate } loaded hourly cost of an employee. */
  function analyze(r0, s) {
    var r = clean(r0);
    var rate = Math.max(0, Number(s.rate) || 0);
    var people = r.users * rate * (r.impact / 100);
    var perHour = people + r.revenue;
    var tier = tierFor(perHour);
    // Outage length is how long recovery really takes; data loss is priced per hour of lost data (the RPO).
    var perIncident = perHour * r.actual + r.dataLoss * r.rpo;
    var annualLoss = perIncident * r.incidents;
    var targetHours = Math.min(r.actual, tier.rto);
    var targetRpo = Math.min(r.rpo, tier.rpo);
    var atTarget = (perHour * targetHours + r.dataLoss * targetRpo) * r.incidents;
    var rtoGap = Math.max(0, r.actual - r.rto);
    var tierGap = r.actual > tier.rto || (r.dataLoss > 0 && r.rpo > tier.rpo);
    var ratio = annualLoss > 0 ? r.drSpend / annualLoss : (r.drSpend > 0 ? Infinity : 0);
    var spendCall = annualLoss <= 0 ? "none" : ratio > 1.5 ? "over" : ratio < 0.1 && tierGap ? "under" : "fit";
    return {
      row: r, perHour: perHour, people: people, tier: tier, perIncident: perIncident, annualLoss: annualLoss,
      savings: Math.max(0, annualLoss - atTarget), rtoGap: rtoGap, meetsOwnRto: r.actual <= r.rto,
      tierGap: tierGap, ratio: ratio, spendCall: spendCall
    };
  }

  function key(name) { return String(name).toLowerCase().replace(/[^a-z0-9]/g, ""); }
  function depList(r) { return String(r.deps || "").split(/[,;]/).map(function (x) { return x.trim(); }).filter(Boolean); }

  /*
   * s.today (ms) for test staleness. Dependencies: when a system goes down, every
   * system that depends on it (directly or through others) goes down too, so its
   * blast radius adds their hourly cost, and a dependent cannot recover faster
   * than what it depends on.
   */
  function portfolio(rows, s) {
    var list = rows.map(function (r) { return analyze(r, s); });
    var index = {};
    list.forEach(function (x) { index[key(x.row.name)] = x; });
    list.forEach(function (x) {
      x.deps = []; x.unknownDeps = [];
      depList(x.row).forEach(function (d) {
        var t = index[key(d)];
        if (t && t !== x) x.deps.push(t); else if (!t) x.unknownDeps.push(d);
      });
    });
    var dependents = function (x) {
      var seen = [], stack = [x];
      while (stack.length) {
        var cur = stack.pop();
        list.forEach(function (y) { if (y !== x && y.deps.indexOf(cur) >= 0 && seen.indexOf(y) < 0) { seen.push(y); stack.push(y); } });
      }
      return seen;
    };
    var slowestUpstream = function (x) {
      var seen = [], stack = x.deps.slice(), worst = null;
      while (stack.length) {
        var cur = stack.pop();
        if (cur === x || seen.indexOf(cur) >= 0) continue;
        seen.push(cur);
        if (!worst || cur.row.actual > worst.row.actual) worst = cur;
        stack = stack.concat(cur.deps);
      }
      return worst;
    };
    var today = s.today || Date.now();
    list.forEach(function (x) {
      x.dependents = dependents(x);
      x.blastPerHour = x.perHour + x.dependents.reduce(function (a, y) { return a + y.perHour; }, 0);
      x.blastAnnual = (x.blastPerHour * x.row.actual + x.row.dataLoss * x.row.rpo) * x.row.incidents;
      var up = slowestUpstream(x);
      x.blockedBy = up && up.row.actual > x.row.rto ? up : null;
      x.testAgeDays = x.row.tested ? Math.floor((today - Date.parse(x.row.tested + "T00:00:00Z")) / 86400000) : null;
      x.testStale = x.testAgeDays == null || x.testAgeDays > 365;
    });
    var sorted = list.slice().sort(function (a, b) { return b.annualLoss - a.annualLoss; });
    var sum = function (k) { return list.reduce(function (a, x) { return a + (typeof k === "function" ? k(x) : x[k]); }, 0); };
    return {
      items: list,
      ranked: sorted,
      annualLoss: sum("annualLoss"),
      savings: sum("savings"),
      drSpend: sum(function (x) { return x.row.drSpend; }),
      missingRto: list.filter(function (x) { return !x.meetsOwnRto; }).length,
      tierGaps: list.filter(function (x) { return x.tierGap; }).length,
      blocked: list.filter(function (x) { return x.blockedBy; }).length,
      stale: list.filter(function (x) { return x.testStale; }).length,
      widest: list.slice().sort(function (a, b) { return b.blastPerHour - a.blastPerHour; })[0] || null
    };
  }

  var api = { TIERS: TIERS, DEMO: DEMO, clean: clean, tierFor: tierFor, analyze: analyze, portfolio: portfolio };
  root.DowntimeCost = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
