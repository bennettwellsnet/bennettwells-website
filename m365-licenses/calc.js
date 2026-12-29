/*
 * Microsoft 365 License Optimizer: the math.
 * Pure functions, no DOM. Exposed as window.M365Licenses (and module.exports for tests).
 *
 * Three kinds of waste per license: seats bought but never assigned (beyond a
 * hiring buffer), seats assigned to people who have not used them, and active
 * users on a plan bigger than they need.
 */
(function (root) {
  "use strict";

  // Demo prices per user per month. Replace with your agreement's prices.
  var DEMO = [
    { sku: "Microsoft 365 E3", price: 36, purchased: 820, assigned: 790, active: 742, downgrade: 60, to: "Microsoft 365 F3" },
    { sku: "Microsoft 365 E5", price: 57, purchased: 120, assigned: 118, active: 110, downgrade: 45, to: "Microsoft 365 E3" },
    { sku: "Microsoft 365 F3", price: 8, purchased: 60, assigned: 52, active: 48, downgrade: 0, to: "" },
    { sku: "Microsoft 365 Copilot", price: 30, purchased: 150, assigned: 138, active: 71, downgrade: 0, to: "" },
    { sku: "Visio Plan 2", price: 15, purchased: 40, assigned: 35, active: 14, downgrade: 0, to: "" },
    { sku: "Project Plan 3", price: 30, purchased: 25, assigned: 25, active: 9, downgrade: 0, to: "" },
    { sku: "Teams Premium", price: 10, purchased: 50, assigned: 20, active: 12, downgrade: 0, to: "" }
  ];

  function clean(r) {
    var n = function (v, lo, hi, d) { v = Number(v); if (!isFinite(v)) v = d; return Math.min(hi, Math.max(lo, v)); };
    var purchased = Math.round(n(r.purchased, 0, 1e6, 0));
    var assigned = Math.round(n(r.assigned, 0, 1e6, 0));
    var active = Math.round(n(r.active, 0, 1e6, 0));
    return {
      sku: String(r.sku || "License").slice(0, 80),
      price: n(r.price, 0, 10000, 0),
      purchased: purchased,
      assigned: assigned,
      active: active,
      downgrade: Math.round(n(r.downgrade, 0, 1e6, 0)),
      to: String(r.to || "").slice(0, 80)
    };
  }

  /* s: { buffer: 0.03 } spare share of purchased seats kept for hiring. */
  function analyze(rows0, s) {
    var rows = rows0.map(clean);
    var price = {};
    rows.forEach(function (r) { price[r.sku] = r.price; });
    var buffer = Math.max(0, Math.min(0.5, Number(s.buffer) || 0));

    var items = rows.map(function (r) {
      var assigned = Math.min(r.assigned, r.purchased);
      var active = Math.min(r.active, assigned);
      var spare = Math.ceil(r.purchased * buffer);
      var unassigned = Math.max(0, r.purchased - assigned - spare);
      var inactive = assigned - active;
      var target = r.to && price[r.to] != null && r.to !== r.sku ? price[r.to] : null;
      var down = target != null && target < r.price ? Math.min(r.downgrade, active) : 0;
      var monthly = r.purchased * r.price;
      var save = (unassigned + inactive) * r.price + down * (r.price - (target || 0));
      var issues = [];
      if (r.assigned > r.purchased) issues.push("More assigned than purchased");
      if (r.active > r.assigned) issues.push("More active than assigned");
      if (r.downgrade > 0 && target == null) issues.push("Pick a cheaper plan to move to");
      return {
        row: r, unassigned: unassigned, inactive: inactive, downgrade: down, spare: spare,
        monthly: monthly, annual: monthly * 12, saveMonthly: save, saveAnnual: save * 12,
        adoption: assigned ? active / assigned : 0, utilization: r.purchased ? assigned / r.purchased : 0,
        issues: issues
      };
    });

    var sum = function (k) { return items.reduce(function (a, x) { return a + x[k]; }, 0); };
    var annual = sum("annual"), saveAnnual = sum("saveAnnual");
    return {
      items: items,
      ranked: items.slice().sort(function (a, b) { return b.saveAnnual - a.saveAnnual; }),
      annual: annual,
      saveAnnual: saveAnnual,
      share: annual ? saveAnnual / annual : 0,
      idleSeats: sum("unassigned") + sum("inactive"),
      downgrades: sum("downgrade")
    };
  }

  var api = { DEMO: DEMO, clean: clean, analyze: analyze };
  root.M365Licenses = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
