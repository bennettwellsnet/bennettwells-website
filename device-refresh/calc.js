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
    var resale = Math.max(0, Math.min(0.9, Number(s.resale) || 0));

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

      var spent = 0, units = 0, fresh = [], credit = 0;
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
          credit += take * r.cost * resale; // buyback on the retired devices, at today's price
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

      out.push({ year: y, units: units, cost: spent, credit: credit, net: spent - credit, byType: byType, backlog: backlog, outOfWarranty: oow, inService: inService });
    }

    var total = out.reduce(function (s2, o) { return s2 + o.cost; }, 0);
    var credits = out.reduce(function (s2, o) { return s2 + o.credit; }, 0);
    var peak = out.reduce(function (p, o) { return o.cost > p.cost ? o : p; }, out[0]);
    return { years: out, total: total, credits: credits, net: total - credits, peak: peak, backlogEnd: out[out.length - 1].backlog, fleet: fleet };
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


  var TYPE_DEFAULTS = {
    "Windows laptop": { cost: 1300, cycle: 4 },
    "Mac laptop": { cost: 2000, cycle: 4 },
    "Desktop": { cost: 950, cycle: 5 },
    "Other": { cost: 1200, cycle: 5 }
  };
  var DESKTOP = /(desktop|optiplex|thinkcentre|elitedesk|prodesk|precision tower|tower|mini pc|nuc|imac|mac mini|mac studio|mac pro|all-in-one|aio)/i;
  var MOBILE = /(ios|ipados|android|iphone|ipad|windows mobile|chrome ?os)/i;

  /*
   * Turn an Intune or Jamf inventory export into cohorts.
   * records/headers come from LabCsv.records; csv is LabCsv (column and date helpers).
   * Uses a purchase date when the file has one, else the enrollment date.
   */
  function fromInventory(records, headers, csv, opts) {
    opts = opts || {};
    var col = {
      os: csv.findCol(headers, ["Operating system", "OS", "Platform", "Operating System Name"]),
      model: csv.findCol(headers, ["Model", "Model Identifier", "Product name", "Hardware model"]),
      purchase: csv.findCol(headers, ["Purchase date", "PO Date", "Purchased", "Purchase Date", "Order date"]),
      enrolled: csv.findCol(headers, ["Enrolled date", "Enrollment date", "Last Enrollment", "Enrolled", "Initial Entry Date", "First seen"]),
      warranty: csv.findCol(headers, ["Warranty Expiration", "Warranty end", "Warranty expiration date", "AppleCare expiration"]),
      chassis: csv.findCol(headers, ["Chassis type", "Form factor", "Device type"])
    };
    var dateCol = col.purchase || col.enrolled;
    var groups = {}, skipped = { mobile: 0, noDate: 0 }, used = 0;
    records.forEach(function (r) {
      var os = col.os ? r[col.os] : "", model = col.model ? r[col.model] : "", chassis = col.chassis ? r[col.chassis] : "";
      if (MOBILE.test(os) || /iphone|ipad/i.test(model)) { skipped.mobile++; return; }
      var t = dateCol ? csv.date(r[dateCol]) : NaN;
      if (!isFinite(t) && col.enrolled && dateCol !== col.enrolled) t = csv.date(r[col.enrolled]);
      if (!isFinite(t)) { skipped.noDate++; return; }
      var year = new Date(t).getUTCFullYear();
      var mac = /mac/i.test(os) || /mac/i.test(model);
      var desk = DESKTOP.test(model) || DESKTOP.test(chassis);
      var type = mac ? (desk ? "Desktop" : "Mac laptop") : /windows/i.test(os) || !os ? (desk ? "Desktop" : "Windows laptop") : "Other";
      var key = type + "|" + year;
      if (!groups[key]) groups[key] = { type: type, year: year, count: 0, wYears: [] };
      groups[key].count++;
      var w = col.warranty ? csv.date(r[col.warranty]) : NaN;
      if (isFinite(w)) groups[key].wYears.push(Math.max(0, (w - t) / (365.25 * 86400000)));
      used++;
    });
    var label = { "Windows laptop": "Windows laptops", "Mac laptop": "MacBooks", "Desktop": "Desktops", "Other": "Other devices" };
    var fleet = Object.keys(groups).map(function (k) {
      var g = groups[k], d = TYPE_DEFAULTS[g.type];
      var w = g.wYears.length ? Math.round(g.wYears.reduce(function (a, b) { return a + b; }, 0) / g.wYears.length) : (opts.warranty || 3);
      return clean({ name: label[g.type] + ", " + g.year, type: g.type, count: g.count, year: g.year, cost: d.cost, warranty: w, cycle: d.cycle });
    }).sort(function (a, b) { return TYPES.indexOf(a.type) - TYPES.indexOf(b.type) || a.year - b.year; });
    return { fleet: fleet, used: used, skipped: skipped, columns: col, dateColumn: dateCol };
  }


  /* Same plan with every refresh cycle shifted by each delta (for example -1, 0, +1). */
  function compareCycles(fleetIn, s, deltas) {
    return deltas.map(function (d) {
      var f = fleetIn.map(function (r) { var c = clean(r); c.cycle = Math.max(1, c.cycle + d); return c; });
      var p = plan(f, s);
      var last = p.years[p.years.length - 1];
      return {
        delta: d, total: p.total, net: p.net, avg: p.total / p.years.length,
        lastOow: last.outOfWarranty, lastShare: last.inService ? last.outOfWarranty / last.inService : 0,
        peak: p.peak, level: levelBudget(f, s, 5000)
      };
    });
  }

  /* Per device type: owning cost per year of use against leasing for the same cycle. rate = share of price per month. */
  function leaseVsBuy(fleetIn, s) {
    var resale = Math.max(0, Math.min(0.9, Number(s.resale) || 0));
    var rate = Math.max(0, Number(s.leaseRate) || 0);
    var labor = Math.max(0, Number(s.labor) || 0);
    var by = {};
    fleetIn.map(clean).forEach(function (r) {
      if (!r.count) return;
      if (!by[r.type]) by[r.type] = { type: r.type, count: 0, cost: 0, cycle: 0 };
      var b = by[r.type];
      b.cost += r.cost * r.count; b.cycle += r.cycle * r.count; b.count += r.count;
    });
    return TYPES.filter(function (t) { return by[t]; }).map(function (t) {
      var b = by[t], price = b.cost / b.count, cycle = b.cycle / b.count;
      var buyYear = (price + labor - price * resale) / cycle;
      var leaseYear = price * rate * 12 + labor / cycle;
      return { type: t, count: b.count, price: price, cycle: cycle, buyYear: buyYear, leaseYear: leaseYear,
        fleetDiff: (leaseYear - buyYear) * b.count, cheaper: leaseYear < buyYear ? "Lease" : "Buy" };
    });
  }

  var api = { compareCycles: compareCycles, leaseVsBuy: leaseVsBuy, TYPE_DEFAULTS: TYPE_DEFAULTS, fromInventory: fromInventory, TYPES: TYPES, DEMO: DEMO, clean: clean, plan: plan, levelBudget: levelBudget, ageProfile: ageProfile };
  root.DeviceRefresh = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
