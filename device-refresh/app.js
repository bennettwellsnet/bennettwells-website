/* Device Refresh Planner: the page. */
(function () {
  "use strict";
  var D = window.DeviceRefresh, L = window.Lab;
  var KEY = "bw.deviceRefresh.v1";
  var COLORS = { "Windows laptop": "#1a3560", "Mac laptop": "#c9a84c", "Desktop": "#64748b", "Other": "#0f766e" };

  var $ = function (id) { return document.getElementById(id); };
  var shared = L.readShared();
  var saved = shared || L.load(KEY, null);
  var fleet = saved && Array.isArray(saved.fleet) ? saved.fleet.map(D.clean) : D.DEMO.map(D.clean);
  var inputs = ["start", "years", "inflation", "labor", "cap", "resale", "leaseRate"];
  if (saved && saved.settings) inputs.forEach(function (k) { if (saved.settings[k] != null) $(k).value = saved.settings[k]; });

  function settings() {
    return {
      start: L.readNum($("start"), 2027),
      years: L.readNum($("years"), 5),
      inflation: L.readNum($("inflation"), 0) / 100,
      labor: L.readNum($("labor"), 0),
      cap: L.readNum($("cap"), 0),
      resale: L.readNum($("resale"), 0) / 100,
      leaseRate: L.readNum($("leaseRate"), 0) / 100
    };
  }

  function persist() {
    var s = {};
    inputs.forEach(function (k) { s[k] = $(k).value; });
    L.save(KEY, { fleet: fleet, settings: s });
  }

  function renderFleet() {
    var tb = $("fleetTable").querySelector("tbody");
    tb.textContent = "";
    fleet.forEach(function (r, i) {
      var tr = document.createElement("tr");
      tr.innerHTML =
        '<td><input class="name" type="text" data-k="name" maxlength="80" aria-label="Group name"></td>' +
        '<td><select data-k="type" aria-label="Device type">' + D.TYPES.map(function (t) { return "<option>" + t + "</option>"; }).join("") + "</select></td>" +
        '<td class="num"><input type="number" data-k="count" min="0" max="100000" step="1" aria-label="Devices"></td>' +
        '<td class="num"><input type="number" data-k="year" min="1990" max="2100" step="1" aria-label="Year bought"></td>' +
        '<td class="num"><input type="number" data-k="cost" min="0" max="100000" step="25" aria-label="Unit cost"></td>' +
        '<td class="num"><input type="number" data-k="warranty" min="0" max="10" step="1" aria-label="Warranty years"></td>' +
        '<td class="num"><input type="number" data-k="cycle" min="1" max="15" step="1" aria-label="Refresh cycle years"></td>' +
        '<td><button type="button" class="icon-btn" aria-label="Remove this group" title="Remove">&times;</button></td>';
      tr.querySelectorAll("[data-k]").forEach(function (inp) {
        inp.value = r[inp.getAttribute("data-k")];
        inp.addEventListener("input", function () {
          var k = inp.getAttribute("data-k");
          r[k] = k === "name" || k === "type" ? inp.value : Number(inp.value);
          update();
        });
        inp.addEventListener("change", function () { Object.assign(r, D.clean(r)); persist(); });
      });
      tr.querySelector(".icon-btn").addEventListener("click", function () {
        fleet.splice(i, 1);
        renderFleet();
        update();
      });
      tb.appendChild(tr);
    });
  }

  function riskPill(y, inService) {
    var share = inService ? y.outOfWarranty / inService : 0;
    if (y.backlog > 0 || share > 0.3) return '<span class="pill bad">High</span>';
    if (share > 0.15) return '<span class="pill warn">Watch</span>';
    return '<span class="pill ok">Low</span>';
  }

  var last = null;

  function update() {
    var s = settings();
    var p = D.plan(fleet, s);
    var flat = D.levelBudget(fleet, s, 5000);
    last = { p: p, s: s, flat: flat };
    var devices = fleet.reduce(function (a, r) { return a + (Number(r.count) || 0); }, 0);
    $("fleetTotal").textContent = L.num(devices);

    var first = p.years[0];
    var endYear = s.start + p.years.length - 1;
    if (devices === 0) {
      $("verdictHead").textContent = "Add some devices to start the forecast.";
      $("verdictText").textContent = "";
    } else {
      $("verdictHead").textContent = first.year + " refresh: " + L.money(first.cost) + " for " + L.num(first.units) + " devices";
      var txt = "The peak year is " + p.peak.year + " at " + L.money(p.peak.cost) + ". Over " + p.years.length + " years the plan costs " + L.money(p.total) + ". ";
      if (p.credits > 0) txt += "Buyback returns " + L.money(p.credits) + ". ";
      txt += flat > 0 ? "A flat budget of " + L.money(flat) + " a year keeps the fleet current through " + endYear + "." : "Nothing comes due in this window.";
      if (s.cap > 0) {
        txt += p.backlogEnd > 0
          ? " Your cap of " + L.money(s.cap) + " leaves " + L.num(p.backlogEnd) + " devices past their cycle at the end of " + endYear + "."
          : " Your cap of " + L.money(s.cap) + " clears every due device by " + endYear + ".";
      }
      $("verdictText").textContent = txt;
    }

    var oowFirst = first.inService ? first.outOfWarranty / first.inService : 0;
    $("stats").innerHTML = [
      ["Devices", L.num(devices), "in the fleet", ""],
      ["Next year", L.moneyShort(first.cost), L.num(first.units) + " devices", ""],
      ["Peak year", String(p.peak.year), L.moneyShort(p.peak.cost), p.peak.cost > 1.5 * (p.total / p.years.length) ? "warn" : ""],
      ["Level budget", L.moneyShort(flat), "per year", ""],
      ["Out of warranty", L.pct(oowFirst), "in " + first.year + " after refresh", oowFirst > 0.3 ? "bad" : oowFirst > 0.15 ? "warn" : "good"]
    ].map(function (t) {
      return '<div class="stat ' + t[3] + '"><div class="k">' + t[0] + '</div><div class="v">' + L.esc(t[1]) + '</div><div class="s">' + L.esc(t[2]) + "</div></div>";
    }).join("");

    var labels = p.years.map(function (y) { return String(y.year); });
    var series = D.TYPES.map(function (t) {
      return { name: t, color: COLORS[t], values: p.years.map(function (y) { return y.byType[t].cost; }) };
    }).filter(function (se) { return se.values.some(function (v) { return v > 0; }); });
    var line = s.cap > 0 ? { name: "Budget cap", color: "#b91c1c", values: p.years.map(function () { return s.cap; }) }
      : flat > 0 ? { name: "Level budget", color: "#b91c1c", values: p.years.map(function () { return flat; }) } : null;
    L.barChart($("costChart"), { labels: labels, series: series, line: line });
    L.legend($("costLegend"), series.map(function (se) { return { name: se.name, color: se.color }; })
      .concat(line ? [{ name: line.name + " (dashed)", color: line.color }] : []));

    var tb = $("yearTable").querySelector("tbody");
    tb.innerHTML = p.years.map(function (y) {
      return "<tr><td>" + y.year + '</td><td class="num">' + L.num(y.units) + '</td><td class="num">' + L.money(y.cost) +
        '</td><td class="num">' + (y.credit ? "-" + L.money(y.credit) : "$0") + '</td><td class="num">' + L.num(y.backlog) + '</td><td class="num">' + L.num(y.outOfWarranty) + "</td><td>" + riskPill(y, y.inService) + "</td></tr>";
    }).join("") + '<tr><td><strong>Total</strong></td><td class="num"><strong>' + L.num(p.years.reduce(function (a, y) { return a + y.units; }, 0)) +
      '</strong></td><td class="num"><strong>' + L.money(p.total) + '</strong></td><td class="num"><strong>' + (p.credits ? "-" + L.money(p.credits) : "$0") + "</strong></td><td></td><td></td><td></td></tr>";

    var cyc = D.compareCycles(fleet, s, [-1, 0, 1, 2]);
    $("cycleTable").querySelector("tbody").innerHTML = cyc.map(function (c) {
      var label = c.delta === 0 ? "As entered" : (c.delta > 0 ? "+" : "") + c.delta + (Math.abs(c.delta) === 1 ? " year" : " years");
      var cls = c.lastShare > 0.3 ? "bad" : c.lastShare > 0.15 ? "warn" : "ok";
      return "<tr" + (c.delta === 0 ? ' class="current"' : "") + "><td>" + label + '</td><td class="num">' + L.money(c.total) + '</td><td class="num">' + L.money(c.avg) +
        '</td><td class="num">' + L.money(c.level) + '</td><td class="num"><span class="pill ' + cls + '">' + L.num(c.lastOow) + " (" + L.pct(c.lastShare) + ")</span></td></tr>";
    }).join("");

    var lb = D.leaseVsBuy(fleet, s);
    $("leaseTable").querySelector("tbody").innerHTML = lb.map(function (x) {
      return "<tr><td>" + x.type + '</td><td class="num">' + L.num(x.count) + '</td><td class="num">' + L.money(x.price) + '</td><td class="num">' + L.money(x.buyYear) +
        '</td><td class="num">' + L.money(x.leaseYear) + '</td><td><span class="pill ' + (x.cheaper === "Buy" ? "info" : "ok") + '">' + x.cheaper + '</span></td><td class="num">' +
        L.money(Math.abs(x.fleetDiff)) + "</td></tr>";
    }).join("") || '<tr><td colspan="7" class="empty">No devices.</td></tr>';

    var ages = D.ageProfile(fleet, s.start);
    L.barChart($("ageChart"), {
      labels: ages.map(function (a) { return a.age + (a.age === 1 ? " yr" : " yrs"); }),
      series: [
        { name: "Under warranty", color: "#10b981", values: ages.map(function (a) { return a.covered; }) },
        { name: "Warranty expired", color: "#ef4444", values: ages.map(function (a) { return a.expired; }) }
      ],
      integer: true,
      format: function (v) { return L.num(Math.round(v)); },
      height: 220
    });
    window.LabLinks.render($("related"), "device-refresh", { fleet: fleet, first: devices ? first : null });
    L.legend($("ageLegend"), [{ name: "Under warranty", color: "#10b981" }, { name: "Warranty expired", color: "#ef4444" }]);
    persist();
  }

  inputs.forEach(function (k) { $(k).addEventListener("input", update); });
  $("useLevel").addEventListener("click", function () {
    $("cap").value = last ? last.flat : 0;
    update();
  });
  $("clearCap").addEventListener("click", function () { $("cap").value = 0; update(); });
  $("addRow").addEventListener("click", function () {
    var y = settings().start - 1;
    fleet.push(D.clean({ name: "New group", type: "Windows laptop", count: 25, year: y, cost: 1300, warranty: 3, cycle: 4 }));
    renderFleet();
    update();
    var rows = $("fleetTable").querySelectorAll("tbody tr");
    rows[rows.length - 1].querySelector("input").focus();
  });
  var bar = window.LabCompany.bar($("demoBar"), {
    tool: "device-refresh",
    clear: function () { fleet = []; renderFleet(); update(); $("status").textContent = "The fleet is empty. Add groups or import an Intune or Jamf export."; },
    demo: function () { fleet = D.DEMO.map(D.clean); renderFleet(); update(); $("status").textContent = "Demo fleet loaded."; }
  });
  $("exportCsv").addEventListener("click", function () {
    if (!last) return;
    var rows = [["Year", "Devices replaced", "Cost", "Backlog after", "Out of warranty"]];
    last.p.years.forEach(function (y) { rows.push([y.year, y.units, Math.round(y.cost), y.backlog, y.outOfWarranty]); });
    rows.push([]);
    rows.push(["Group", "Type", "Devices", "Bought", "Unit cost", "Warranty", "Cycle"]);
    fleet.forEach(function (r) { rows.push([r.name, r.type, r.count, r.year, r.cost, r.warranty, r.cycle]); });
    L.csv("device-refresh-plan.csv", rows);
    $("status").textContent = "Plan downloaded.";
  });

  $("csvFile").addEventListener("change", function () {
    var f = this.files && this.files[0];
    if (!f) return;
    if (f.size > 20 * 1024 * 1024) { $("importStatus").textContent = "That file is over 20 MB. Export fewer columns and try again."; return; }
    var reader = new FileReader();
    reader.onload = function () {
      var C = window.LabCsv, r = C.records(String(reader.result));
      var out = D.fromInventory(r.records, r.headers, C);
      if (!out.dateColumn) { $("importStatus").textContent = "No purchase or enrollment date column found. Headers seen: " + r.headers.slice(0, 8).join(", ") + "."; return; }
      if (!out.used) { $("importStatus").textContent = "No laptops or desktops with a usable date were found in " + f.name + "."; return; }
      var mode = document.querySelector('input[name="importMode"]:checked').value;
      fleet = mode === "add" ? fleet.concat(out.fleet) : out.fleet;
      bar.markOwn();
      renderFleet();
      update();
      var skip = [];
      if (out.skipped.mobile) skip.push(out.skipped.mobile + " phones or tablets");
      if (out.skipped.noDate) skip.push(out.skipped.noDate + " without a date");
      $("importStatus").textContent = "Imported " + L.num(out.used) + " devices into " + out.fleet.length + " groups using the “" + out.dateColumn + "” column" +
        (skip.length ? ". Skipped " + skip.join(" and ") : "") + ". Check the unit costs in the table above.";
    };
    reader.onerror = function () { $("importStatus").textContent = "Could not read that file."; };
    reader.readAsText(f);
    this.value = "";
  });
  $("sampleCsv").addEventListener("click", function () {
    var rows = [["Device name", "Enrolled date", "OS", "OS version", "Model", "Serial number"]];
    var models = [["Windows", "Latitude 5440"], ["Windows", "OptiPlex 7010"], ["macOS", "MacBook Pro (14-inch)"], ["macOS", "MacBook Air (M3)"]];
    for (var i = 0; i < 40; i++) {
      var m = models[i % 4], y = 2021 + (i % 5);
      rows.push(["DEV-" + (100 + i), y + "-0" + (1 + (i % 9)) + "-15", m[0], m[0] === "Windows" ? "10.0.22631" : "14.5", m[1], "SN" + (5000 + i)]);
    }
    L.csv("sample-intune-export.csv", rows);
  });

  L.navToggle();
  L.sharedBanner($("shareBanner"), !!shared);
  L.toolbar($("shareBar"), function () { var s = {}; inputs.forEach(function (k) { s[k] = $(k).value; }); return { fleet: fleet, settings: s }; });
  renderFleet();
  update();
})();
