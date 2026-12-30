/* Downtime Cost and DR Planner: the page. */
(function () {
  "use strict";
  var C = window.DowntimeCost, L = window.Lab;
  var KEY = "bw.downtimeCost.v1";
  var TIER_COLORS = { 1: "#b91c1c", 2: "#d97706", 3: "#1a3560", 4: "#64748b" };
  var $ = function (id) { return document.getElementById(id); };

  var shared = L.readShared();
  var saved = shared || L.load(KEY, null);
  var rows = saved && Array.isArray(saved.rows) ? saved.rows.map(C.clean) : C.DEMO.map(C.clean);
  if (saved && saved.rate != null) $("rate").value = saved.rate;

  var COLS = [
    ["name", "text", "System"], ["users", "number", "Users", 0, 1000000, 1], ["impact", "number", "Work lost percent", 0, 100, 5],
    ["revenue", "number", "Revenue per hour", 0, 1e9, 500], ["rto", "number", "RTO hours", 0, 2000, 0.5], ["rpo", "number", "RPO hours", 0, 2000, 0.25],
    ["actual", "number", "Real recovery hours", 0, 2000, 0.5], ["incidents", "number", "Incidents per year", 0, 100, 0.25],
    ["dataLoss", "number", "Data loss per hour", 0, 1e9, 100], ["drSpend", "number", "DR spend per year", 0, 1e9, 1000],
    ["deps", "deps", "Depends on"], ["tested", "date", "Last restore test"]
  ];

  function persist() { L.save(KEY, { rows: rows, rate: $("rate").value }); }

  function renderTiers() {
    $("tierTable").querySelector("tbody").innerHTML = C.TIERS.map(function (t) {
      var range = t.minPerHour > 0 ? L.money(t.minPerHour) + "+" : "Under " + L.money(C.TIERS[2].minPerHour);
      return "<tr><td><strong>" + t.name + '</strong><br><span class="hint">' + t.label + '</span></td><td class="num">' + range +
        '</td><td class="num">' + t.rto + ' h</td><td class="num">' + (t.rpo < 1 ? t.rpo * 60 + " min" : t.rpo + " h") + "</td></tr>";
    }).join("");
  }

  function renderRows() {
    var tb = $("sysTable").querySelector("tbody");
    tb.textContent = "";
    rows.forEach(function (r, i) {
      var tr = document.createElement("tr");
      tr.innerHTML = COLS.map(function (c) {
        if (c[1] === "text") return '<td><input class="name" type="text" data-k="' + c[0] + '" maxlength="80" aria-label="' + c[2] + '"></td>';
        if (c[1] === "deps") return '<td><input class="name" type="text" data-k="deps" maxlength="300" list="sysNames" aria-label="Depends on"></td>';
        if (c[1] === "date") return '<td><input type="date" data-k="tested" aria-label="Last restore test"></td>';
        return '<td class="num"><input type="number" data-k="' + c[0] + '" min="' + c[3] + '" max="' + c[4] + '" step="' + c[5] + '" aria-label="' + c[2] + '"></td>';
      }).join("") + '<td><button type="button" class="icon-btn" aria-label="Remove this system" title="Remove">&times;</button></td>';
      tr.querySelectorAll("[data-k]").forEach(function (inp) {
        var k = inp.getAttribute("data-k");
        inp.value = r[k];
        inp.addEventListener("input", function () { r[k] = k === "name" || k === "deps" || k === "tested" ? inp.value : Number(inp.value); update(); });
        inp.addEventListener("change", function () { Object.assign(r, C.clean(r)); persist(); });
      });
      tr.querySelector(".icon-btn").addEventListener("click", function () { rows.splice(i, 1); renderRows(); update(); });
      tb.appendChild(tr);
    });
  }

  var last = null;

  function update() {
    var s = { rate: L.readNum($("rate"), 0) };
    s.today = Date.now();
    var p = C.portfolio(rows, s);
    $("sysNames").innerHTML = rows.map(function (r) { return '<option value="' + L.esc(r.name) + '">'; }).join("");
    last = p;
    if (!p.items.length) {
      $("verdictHead").textContent = "Add a system to see its downtime cost.";
      $("verdictText").textContent = "";
    } else {
      var top = p.ranked[0];
      $("verdictHead").textContent = L.money(p.annualLoss) + " a year in expected outage loss";
      var t = top.row.name + " carries the most risk at " + L.money(top.annualLoss) + " a year (" + L.money(top.perHour) + " for every hour down). ";
      t += p.savings > 0
        ? "Meeting each system's tier targets would avoid about " + L.money(p.savings) + " a year. "
        : "Every system already recovers within its tier targets. ";
      t += p.missingRto > 0 ? p.missingRto + " of " + p.items.length + " systems recover slower than their own RTO. " : "All systems meet their own RTO. ";
      if (p.widest && p.widest.dependents.length) t += p.widest.row.name + " has the widest blast radius: it takes down " + p.widest.dependents.length + " other " + (p.widest.dependents.length === 1 ? "system" : "systems") + ", " + L.money(p.widest.blastPerHour) + " an hour. ";
      if (p.stale) t += p.stale + (p.stale === 1 ? " system has" : " systems have") + " no restore test in the last year.";
      $("verdictText").textContent = t;
    }

    var ratio = p.annualLoss > 0 ? p.drSpend / p.annualLoss : 0;
    $("stats").innerHTML = [
      ["Yearly exposure", L.moneyShort(p.annualLoss), "expected loss", ""],
      ["DR spend", L.moneyShort(p.drSpend), L.pct(ratio) + " of exposure", ""],
      ["Avoidable", L.moneyShort(p.savings), "per year at tier targets", p.savings > 0 ? "warn" : "good"],
      ["Miss own RTO", p.missingRto + " / " + p.items.length, "systems", p.missingRto ? "bad" : "good"],
      ["Below tier", p.tierGaps + " / " + p.items.length, "systems", p.tierGaps ? "warn" : "good"],
      ["Untested", p.stale + " / " + p.items.length, "no restore test in a year", p.stale ? "warn" : "good"]
    ].map(function (x) {
      return '<div class="stat ' + x[3] + '"><div class="k">' + x[0] + '</div><div class="v">' + L.esc(x[1]) + '</div><div class="s">' + L.esc(x[2]) + "</div></div>";
    }).join("");

    L.hbarChart($("lossChart"), {
      rows: p.ranked.map(function (x) { return { label: x.row.name, value: x.annualLoss, color: TIER_COLORS[x.tier.id] }; })
    });
    L.legend($("lossLegend"), C.TIERS.map(function (t) { return { name: t.name + " · " + t.label, color: TIER_COLORS[t.id] }; }));

    $("resultTable").querySelector("tbody").innerHTML = p.ranked.map(function (x) {
      var rec = x.meetsOwnRto
        ? (x.tierGap ? '<span class="pill warn">Below tier</span>' : '<span class="pill ok">On target</span>')
        : '<span class="pill bad">' + L.num(x.rtoGap, x.rtoGap % 1 ? 1 : 0) + " h over RTO</span>";
      var sp = { over: '<span class="pill info">Heavy</span>', under: '<span class="pill bad">Thin</span>', fit: '<span class="pill ok">Fits</span>', none: '<span class="pill mute">-</span>' }[x.spendCall];
      return '<tr><td class="label-cell">' + L.esc(x.row.name) + '</td><td class="num">' + L.money(x.perHour) + "</td><td>" + x.tier.name +
        '</td><td class="num">' + L.money(x.annualLoss) + "</td><td>" + rec + "</td><td>" + sp + '</td><td class="num">' + L.money(x.savings) + "</td></tr>";
    }).join("");

    $("depTable").querySelector("tbody").innerHTML = p.items.slice().sort(function (a, b) { return b.blastPerHour - a.blastPerHour; }).map(function (x) {
      var meet = x.blockedBy
        ? '<span class="pill bad">Waits on ' + L.esc(x.blockedBy.row.name) + ", " + x.blockedBy.row.actual + " h</span>"
        : x.meetsOwnRto ? '<span class="pill ok">Yes</span>' : '<span class="pill warn">Misses own RTO</span>';
      if (x.unknownDeps.length) meet += ' <span class="pill mute">Unknown: ' + L.esc(x.unknownDeps.join(", ")) + "</span>";
      var test = x.testAgeDays == null ? '<span class="pill bad">Never</span>'
        : '<span class="pill ' + (x.testStale ? "bad" : x.testAgeDays > 180 ? "warn" : "ok") + '">' + (x.testAgeDays < 60 ? x.testAgeDays + " days ago" : Math.round(x.testAgeDays / 30) + " months ago") + "</span>";
      return '<tr><td class="label-cell">' + L.esc(x.row.name) + '</td><td class="num">' + x.dependents.length + '</td><td class="num">' + L.money(x.blastPerHour) + "</td><td>" + meet + "</td><td>" + test + "</td></tr>";
    }).join("");
    window.LabLinks.render($("related"), "downtime-cost", { rows: rows });
    persist();
  }

  $("rate").addEventListener("input", update);
  $("addRow").addEventListener("click", function () {
    rows.push(C.clean({ name: "New system", users: 50, impact: 50, revenue: 0, rto: 8, rpo: 4, actual: 8, incidents: 0.5, dataLoss: 0, drSpend: 0, deps: "", tested: "" }));
    renderRows();
    update();
    var trs = $("sysTable").querySelectorAll("tbody tr");
    trs[trs.length - 1].querySelector("input").focus();
  });
  window.LabCompany.bar($("demoBar"), {
    tool: "downtime-cost",
    clear: function () { rows = []; renderRows(); update(); $("status").textContent = "No systems yet. Add your key systems below."; },
    demo: function () { rows = C.DEMO.map(C.clean); renderRows(); update(); $("status").textContent = "Demo systems loaded."; }
  });
  $("exportCsv").addEventListener("click", function () {
    if (!last) return;
    var out = [["System", "Cost per hour", "Tier", "RTO", "Real recovery", "RPO", "Incidents per year", "Expected yearly loss", "DR spend", "Savings at tier target", "Depends on", "Blast per hour", "Last restore test"]];
    last.ranked.forEach(function (x) {
      out.push([x.row.name, Math.round(x.perHour), x.tier.name, x.row.rto, x.row.actual, x.row.rpo, x.row.incidents, Math.round(x.annualLoss), x.row.drSpend, Math.round(x.savings), x.row.deps, Math.round(x.blastPerHour), x.row.tested]);
    });
    L.csv("downtime-cost-analysis.csv", out);
    $("status").textContent = "Analysis downloaded.";
  });

  L.navToggle();
  L.sharedBanner($("shareBanner"), !!shared);
  L.toolbar($("shareBar"), function () { return { rows: rows, rate: $("rate").value }; });
  renderTiers();
  renderRows();
  update();
})();
