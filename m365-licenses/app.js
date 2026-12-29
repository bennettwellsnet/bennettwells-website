/* Microsoft 365 License Optimizer: the page. */
(function () {
  "use strict";
  var M = window.M365Licenses, L = window.Lab;
  var KEY = "bw.m365Licenses.v1";
  var $ = function (id) { return document.getElementById(id); };

  var saved = L.load(KEY, null);
  var rows = saved && Array.isArray(saved.rows) ? saved.rows.map(M.clean) : M.DEMO.map(M.clean);
  if (saved && saved.buffer != null) $("buffer").value = saved.buffer;

  function persist() { L.save(KEY, { rows: rows, buffer: $("buffer").value }); }

  function renderRows() {
    var tb = $("licTable").querySelector("tbody");
    tb.textContent = "";
    rows.forEach(function (r, i) {
      var tr = document.createElement("tr");
      tr.innerHTML =
        '<td><input class="name" type="text" data-k="sku" maxlength="80" aria-label="License name"></td>' +
        '<td class="num"><input type="number" data-k="price" min="0" max="10000" step="0.5" aria-label="Price per user per month"></td>' +
        '<td class="num"><input type="number" data-k="purchased" min="0" max="1000000" step="1" aria-label="Purchased seats"></td>' +
        '<td class="num"><input type="number" data-k="assigned" min="0" max="1000000" step="1" aria-label="Assigned seats"></td>' +
        '<td class="num"><input type="number" data-k="active" min="0" max="1000000" step="1" aria-label="Active users"></td>' +
        '<td class="num"><input type="number" data-k="downgrade" min="0" max="1000000" step="1" aria-label="Users who could downgrade"></td>' +
        '<td><select data-k="to" aria-label="Plan to move them to"></select></td>' +
        '<td><button type="button" class="icon-btn" aria-label="Remove this license" title="Remove">&times;</button></td>';
      var sel = tr.querySelector("select");
      fillSelect(sel, r);
      tr.querySelectorAll("[data-k]").forEach(function (inp) {
        var k = inp.getAttribute("data-k");
        if (k !== "to") inp.value = r[k];
        inp.addEventListener("input", function () {
          r[k] = k === "sku" || k === "to" ? inp.value : Number(inp.value);
          update();
        });
        inp.addEventListener("change", function () {
          Object.assign(r, M.clean(r));
          if (k === "sku") renderRows();
          persist();
        });
      });
      tr.querySelector(".icon-btn").addEventListener("click", function () { rows.splice(i, 1); renderRows(); update(); });
      tb.appendChild(tr);
    });
  }

  function fillSelect(sel, r) {
    sel.textContent = "";
    var none = document.createElement("option");
    none.value = "";
    none.textContent = "None";
    sel.appendChild(none);
    rows.forEach(function (o) {
      if (o === r) return;
      var opt = document.createElement("option");
      opt.value = o.sku;
      opt.textContent = o.sku;
      sel.appendChild(opt);
    });
    sel.value = r.to;
    if (sel.value !== r.to) { r.to = ""; sel.value = ""; }
  }

  var last = null;

  function update() {
    var res = M.analyze(rows, { buffer: L.readNum($("buffer"), 0) / 100 });
    last = res;
    if (!res.items.length) {
      $("verdictHead").textContent = "Add a license to start.";
      $("verdictText").textContent = "";
    } else {
      $("verdictHead").textContent = L.money(res.saveAnnual) + " a year in license savings";
      var top = res.ranked[0];
      var t = "That is " + L.pct(res.share) + " of " + L.money(res.annual) + " in yearly license spend. ";
      if (top && top.saveAnnual > 0) t += top.row.sku + " is the biggest opportunity at " + L.money(top.saveAnnual) + ". ";
      var low = res.items.filter(function (x) { return x.row.assigned >= 10 && x.adoption < 0.6; })
        .sort(function (a, b) { return a.adoption - b.adoption; });
      if (low.length) t += low.map(function (x) { return x.row.sku; }).slice(0, 3).join(", ") + (low.length === 1 ? " has" : " have") + " under 60% usage; check training or take seats back.";
      $("verdictText").textContent = t;
    }

    $("stats").innerHTML = [
      ["Yearly spend", L.moneyShort(res.annual), "all licenses", ""],
      ["Savings", L.moneyShort(res.saveAnnual), L.pct(res.share) + " of spend", res.share > 0.1 ? "warn" : "good"],
      ["Idle seats", L.num(res.idleSeats), "unassigned or inactive", res.idleSeats > 0 ? "warn" : "good"],
      ["Downgrades", L.num(res.downgrades), "users on too big a plan", ""]
    ].map(function (x) {
      return '<div class="stat ' + x[3] + '"><div class="k">' + x[0] + '</div><div class="v">' + L.esc(x[1]) + '</div><div class="s">' + L.esc(x[2]) + "</div></div>";
    }).join("");

    L.hbarChart($("saveChart"), {
      rows: res.ranked.filter(function (x) { return x.saveAnnual > 0; }).map(function (x) {
        return { label: x.row.sku, value: x.saveAnnual, color: "#1a3560" };
      })
    });

    $("resultTable").querySelector("tbody").innerHTML = res.ranked.map(function (x) {
      var cls = x.adoption >= 0.85 ? "ok" : x.adoption >= 0.6 ? "warn" : "bad";
      var flag = x.issues.length ? '<br><span class="hint">' + L.esc(x.issues.join("; ")) + "</span>" : "";
      return '<tr><td class="label-cell">' + L.esc(x.row.sku) + flag + '</td><td class="num">' + L.money(x.annual) + '</td><td class="num">' + L.num(x.unassigned) +
        '</td><td class="num">' + L.num(x.inactive) + '</td><td class="num">' + L.num(x.downgrade) + '</td><td><span class="pill ' + cls + '">' + L.pct(x.adoption) +
        '</span></td><td class="num">' + L.money(x.saveAnnual) + "</td></tr>";
    }).join("") + '<tr><td><strong>Total</strong></td><td class="num"><strong>' + L.money(res.annual) + '</strong></td><td></td><td></td><td></td><td></td><td class="num"><strong>' + L.money(res.saveAnnual) + "</strong></td></tr>";
    persist();
  }

  $("buffer").addEventListener("input", update);
  $("addRow").addEventListener("click", function () {
    rows.push(M.clean({ sku: "New license " + (rows.length + 1), price: 10, purchased: 10, assigned: 10, active: 10, downgrade: 0, to: "" }));
    renderRows();
    update();
    var trs = $("licTable").querySelectorAll("tbody tr");
    trs[trs.length - 1].querySelector("input").focus();
  });
  $("resetDemo").addEventListener("click", function () { rows = M.DEMO.map(M.clean); renderRows(); update(); $("status").textContent = "Demo licenses restored."; });
  $("exportCsv").addEventListener("click", function () {
    if (!last) return;
    var out = [["License", "Price per month", "Purchased", "Assigned", "Active", "Unassigned waste", "Inactive", "Downgrade", "Move to", "Yearly cost", "Yearly savings"]];
    last.ranked.forEach(function (x) {
      out.push([x.row.sku, x.row.price, x.row.purchased, x.row.assigned, x.row.active, x.unassigned, x.inactive, x.downgrade, x.row.to, Math.round(x.annual), Math.round(x.saveAnnual)]);
    });
    L.csv("m365-license-findings.csv", out);
    $("status").textContent = "Findings downloaded.";
  });

  L.navToggle();
  renderRows();
  update();
})();
