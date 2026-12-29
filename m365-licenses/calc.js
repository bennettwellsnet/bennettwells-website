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


  var FREE = /(free|trial|viral|exploratory|adhoc|ad hoc|self-service|power automate free|individual)/i;

  function prettySku(s) {
    s = String(s).trim().replace(/\s+/g, " ");
    if (s !== s.toUpperCase()) return s;
    return s.split(" ").map(function (w) {
      if (/\d/.test(w) || w.length <= 2) return w;
      if (w === "AND" || w === "FOR") return w.toLowerCase();
      return w.charAt(0) + w.slice(1).toLowerCase();
    }).join(" ");
  }

  function splitProducts(cell) {
    cell = String(cell || "").trim();
    if (!cell) return [];
    var parts = /[+;|]/.test(cell) ? cell.split(/[+;|]/) : cell.split(",");
    return parts.map(function (x) { return x.trim(); }).filter(Boolean);
  }

  /*
   * Read the Microsoft 365 "Active users" report (or a users export with a
   * licenses column and a last-activity date). Counts assigned and active users
   * per product and lists the inactive people. Existing rows keep their price,
   * purchased count and downgrade settings.
   */
  function fromUsage(records, headers, csv, existing, opts) {
    opts = opts || {};
    var days = opts.days || 90;
    var col = {
      upn: csv.findCol(headers, ["User Principal Name", "UserPrincipalName", "UPN", "Email", "Sign-in name"]),
      name: csv.findCol(headers, ["Display Name", "DisplayName", "Name"]),
      products: csv.findCol(headers, ["Assigned Products", "Licenses", "Assigned licenses", "Products", "License"]),
      last: csv.findCol(headers, ["Last Activity Date", "Last activity date (UTC)", "Last sign-in", "LastSignInDateTime", "Last activity"]),
      deleted: csv.findCol(headers, ["Is Deleted", "IsDeleted"]),
      refresh: csv.findCol(headers, ["Report Refresh Date", "Report date"])
    };
    if (!col.products) return { error: "No licenses or assigned products column found." };

    var ref = NaN;
    if (col.refresh) records.some(function (r) { ref = csv.date(r[col.refresh]); return isFinite(ref); });
    if (!isFinite(ref) && col.last) {
      records.forEach(function (r) { var t = csv.date(r[col.last]); if (isFinite(t) && !(t <= ref)) ref = t; });
    }
    if (!isFinite(ref)) ref = opts.today || Date.now();
    var cutoff = ref - days * 86400000;

    var byKey = {}, users = 0, skippedFree = {}, noActivityCol = !col.last;
    records.forEach(function (r) {
      if (col.deleted && /^true$/i.test(r[col.deleted])) return;
      var prods = splitProducts(r[col.products]);
      if (!prods.length) return;
      users++;
      var t = col.last ? csv.date(r[col.last]) : NaN;
      var active = noActivityCol ? true : isFinite(t) && t >= cutoff;
      prods.forEach(function (p) {
        var name = prettySku(p);
        if (FREE.test(name)) { skippedFree[name] = (skippedFree[name] || 0) + 1; return; }
        var k = csv.norm(name);
        if (!byKey[k]) byKey[k] = { sku: name, assigned: 0, active: 0, inactiveUsers: [] };
        var b = byKey[k];
        b.assigned++;
        if (active) b.active++;
        else b.inactiveUsers.push({ upn: col.upn ? r[col.upn] : "", name: col.name ? r[col.name] : "", last: isFinite(t) ? new Date(t).toISOString().slice(0, 10) : "Never" });
      });
    });

    // fresh: keep only licenses in the file (prices and downgrade picks carry over); purchased starts at assigned.
    var rows = (existing || []).map(clean), seen = {};
    if (opts.fresh) rows = rows.filter(function (r) { return byKey[csv.norm(r.sku)]; });
    rows.forEach(function (r) {
      var b = byKey[csv.norm(r.sku)];
      if (!b) return;
      seen[csv.norm(r.sku)] = true;
      r.assigned = b.assigned;
      r.active = b.active;
      if (opts.fresh || r.purchased < r.assigned) r.purchased = r.assigned;
      if (r.downgrade > r.active) r.downgrade = 0;
    });
    if (opts.fresh) rows.forEach(function (r) { if (r.to && !byKey[csv.norm(r.to)]) r.to = ""; });
    var added = [];
    Object.keys(byKey).forEach(function (k) {
      if (seen[k]) return;
      var b = byKey[k];
      var row = clean({ sku: b.sku, price: 0, purchased: b.assigned, assigned: b.assigned, active: b.active, downgrade: 0, to: "" });
      rows.push(row);
      added.push(row.sku);
    });
    var inactive = {};
    Object.keys(byKey).forEach(function (k) { inactive[byKey[k].sku] = byKey[k].inactiveUsers; });
    return {
      rows: rows, users: users, products: Object.keys(byKey).length, added: added, inactive: inactive,
      skippedFree: Object.keys(skippedFree), reference: new Date(ref).toISOString().slice(0, 10), days: days,
      noActivityCol: noActivityCol, columns: col
    };
  }

  var api = { DEMO: DEMO, clean: clean, analyze: analyze, fromUsage: fromUsage, prettySku: prettySku, splitProducts: splitProducts };
  root.M365Licenses = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
