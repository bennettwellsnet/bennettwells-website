/*
 * Device Refresh Planner: the math.
 * Pure functions, no DOM. Exposed as window.DeviceRefresh (and module.exports for tests).
 *
 * A fleet is a list of cohorts: devices of one type bought in one year.
 * Each year, every cohort that has reached its refresh cycle is due. Due
 * devices are replaced oldest first. With a yearly budget cap, whatever does
 * not fit rolls into the next year as backlog and keeps aging.
 */
(function (root) {
  "use strict";

  var TYPES = ["Windows laptop", "Mac laptop", "Desktop", "Other"];

  var DEMO = [
    { name: "Windows laptops, 2021", type: "Windows laptop", count: 140, year: 2021, cost: 1250, warranty: 3, cycle: 4 },
    { name: "Windows laptops, 2022", type: "Windows laptop", count: 180, year: 2022, cost: 1250, warranty: 3, cycle: 4 },
    { name: "Windows laptops, 2023", type: "Windows laptop", count: 160, year: 2023, cost: 1300, warranty: 3, cycle: 4 },
    { name: "Windows laptops, 2024", type: "Windows laptop", count: 120, year: 2024, cost: 1300, warranty: 3, cycle: 4 },
    { name: "Windows laptops, 2025", type: "Windows laptop", count: 100, year: 2025, cost: 1350, warranty: 3, cycle: 4 },
    { name: "MacBooks, 2022", type: "Mac laptop", count: 90, year: 2022, cost: 2100, warranty: 3, cycle: 4 },
    { name: "MacBooks, 2024", type: "Mac laptop", count: 110, year: 2024, cost: 2000, warranty: 3, cycle: 4 },
    { name: "MacBooks, 2025", type: "Mac laptop", count: 60, year: 2025, cost: 1900, warranty: 3, cycle: 4 },
    { name: "Desktops, 2020", type: "Desktop", count: 40, year: 2020, cost: 950, warranty: 3, cycle: 5 },
    { name: "Conference room PCs, 2021", type: "Other", count: 15, year: 2021, cost: 1800, warranty: 3, cycle: 5 }
  ];

  function clean(row) {
    var n = function (v, lo, hi, d) { v = Number(v); if (!isFinite(v)) v = d; return Math.min(hi, Math.max(lo, v)); };
    return {
      name: String(row.name || "Devices").slice(0, 80),
      type: TYPES.indexOf(row.type) >= 0 ? row.type : "Other",
      count: Math.round(n(row.count, 0, 100000, 0)),
      year: Math.round(n(row.year, 1990, 2100, 2024)),
      cost: n(row.cost, 0, 100000, 0),
      warranty: Math.round(n(row.warranty, 0, 10, 3)),
      cycle: Math.round(n(row.cycle, 1, 15, 4))
    };
  }

  /*
   * settings: { start, years, inflation (0.03), labor (per device), cap (0 = none) }
   * Returns { years: [ {year, units, cost, byType:{type:{units,cost}}, backlog, outOfWarranty, inService} ], total, peak, backlogEnd }
   */
  function plan(fleetIn, s) {
    var fleet = fleetIn.map(clean);
    var start = Math.round(s.start), span = Math.max(1, Math.min(10, Math.round(s.years)));
    var infl = Number(s.inflation) || 0, labor = Math.max(0, Number(s.labor) || 0);
    var cap = Math.max(0, Number(s.cap) || 0);

    var cohorts = [];
    fleet.forEach(function (r, i) { if (r.count > 0) cohorts.push({ row: i, units: r.count, bought: r.year }); });

    var out = [];
    for (var k = 0; k < span; k++) {
      var y = start + k;
      var factor = Math.pow(1 + infl, k);
      var byType = {};
      TYPES.forEach(function (t) { byType[t] = { units: 0, cost: 0 }; });

      var due = cohorts.filter(function (c) { return c.units > 0 && c.bought + fleet[c.row].cycle <= y; });
      due.sort(function (a, b) { return a.bought - b.bought || a.row - b.row; });

      var spent = 0, units = 0, fresh = [];
      for (var d = 0; d < due.length; d++) {
        var c = due[d], r = fleet[c.row];
        var each = r.cost * factor + labor;
        var take = c.units;
        if (cap > 0) {
          var room = cap - spent;
          take = each > 0 ? Math.min(c.units, Math.floor((room + 1e-6) / each)) : c.units;
          if (take < 0) take = 0;
        }
        if (take > 0) {
          c.units -= take;
          spent += take * each;
          units += take;
          byType[r.type].units += take;
          byType[r.type].cost += take * each;
          fresh.push({ row: c.row, units: take, bought: y });
        }
      }
      cohorts = cohorts.filter(function (c) { return c.units > 0; }).concat(fresh);

      var backlog = 0, oow = 0, inService = 0;
      cohorts.forEach(function (c) {
        var r = fleet[c.row];
        inService += c.units;
        if (c.bought + r.cycle <= y) backlog += c.units;
        if (y >= c.bought + r.warranty) oow += c.units;
      });

      out.push({ year: y, units: units, cost: spent, byType: byType, backlog: backlog, outOfWarranty: oow, inService: inService });
    }

    var total = out.reduce(function (s2, o) { return s2 + o.cost; }, 0);
    var peak = out.reduce(function (p, o) { return o.cost > p.cost ? o : p; }, out[0]);
    return { years: out, total: total, peak: peak, backlogEnd: out[out.length - 1].backlog, fleet: fleet };
  }

  /* Smallest flat yearly budget (rounded up to $step) that leaves no backlog at the end of the horizon. */
  function levelBudget(fleet, s, step) {
    step = step || 5000;
    var open = plan(fleet, Object.assign({}, s, { cap: 0 }));
    if (open.total <= 0) return 0;
    var hi = Math.max(step, open.peak.cost), lo = 0;
    if (plan(fleet, Object.assign({}, s, { cap: hi })).backlogEnd > 0) return Math.ceil(hi / step) * step;
    for (var i = 0; i < 40; i++) {
      var mid = (lo + hi) / 2;
      if (plan(fleet, Object.assign({}, s, { cap: mid })).backlogEnd > 0) lo = mid; else hi = mid;
    }
    var flat = Math.ceil(hi / step) * step;
    while (flat > step && plan(fleet, Object.assign({}, s, { cap: flat - step })).backlogEnd === 0) flat -= step;
    return flat;
  }

  /* Age profile at the start of the plan: units by age in years, split by warranty status. */
  function ageProfile(fleetIn, start) {
    var rows = {};
    fleetIn.map(clean).forEach(function (r) {
      var age = Math.max(0, start - r.year);
      if (!rows[age]) rows[age] = { age: age, covered: 0, expired: 0, pastCycle: 0 };
      var expired = start >= r.year + r.warranty;
      rows[age][expired ? "expired" : "covered"] += r.count;
      if (start >= r.year + r.cycle) rows[age].pastCycle += r.count;
    });
    return Object.keys(rows).map(Number).sort(function (a, b) { return a - b; }).map(function (k) { return rows[k]; });
  }

  var api = { TYPES: TYPES, DEMO: DEMO, clean: clean, plan: plan, levelBudget: levelBudget, ageProfile: ageProfile };
  root.DeviceRefresh = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
