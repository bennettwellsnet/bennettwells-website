/* Microsoft 365 License Optimizer: the page. */
(function () {
  "use strict";
  var M = window.M365Licenses, L = window.Lab;
  var KEY = "bw.m365Licenses.v1";
  var $ = function (id) { return document.getElementById(id); };

  var shared = L.readShared();
  var saved = shared || L.load(KEY, null);
  var rows = saved && Array.isArray(saved.rows) ? saved.rows.map(M.clean) : M.DEMO.map(M.clean);
  if (saved && saved.buffer != null) $("buffer").value = saved.buffer;
  if (saved && saved.renewal) $("renewal").value = saved.renewal;
  var reclaim = !shared && saved && saved.reclaim ? saved.reclaim : null; // { reference, days, inactive: { sku: [users] } }

  function persist() { L.save(KEY, { rows: rows, buffer: $("buffer").value, renewal: $("renewal").value, reclaim: reclaim }); }

  function renewalText(save) {
    var v = $("renewal").value;
    if (!v) return "";
    var days = Math.round((Date.parse(v + "T00:00:00") - Date.now()) / 86400000);
    if (days < 0) return " The renewal date has passed; set the next one.";
    var start = new Date(Date.parse(v + "T00:00:00") - 45 * 86400000);
    var startTxt = start.toLocaleDateString("en-US", { month: "long", day: "numeric" });
    if (days <= 45) return " Renewal is " + days + " days away, so reduce seat counts now to keep " + L.money(save) + ".";
    return " Renewal is " + days + " days away; start the clean-up by " + startTxt + ".";
  }

  function renderReclaim() {
    var card = $("reclaimCard");
    if (!reclaim || !reclaim.inactive) { card.hidden = true; return; }
    var skus = Object.keys(reclaim.inactive).filter(function (k) { return reclaim.inactive[k].length; });
    if (!skus.length) { card.hidden = true; return; }
    card.hidden = false;
    var sel = $("reclaimSku"), keep = sel.value;
    sel.textContent = "";
    skus.forEach(function (k) {
      var o = document.createElement("option");
      o.value = k;
      o.textContent = k + " (" + reclaim.inactive[k].length + ")";
      sel.appendChild(o);
    });
    if (skus.indexOf(keep) >= 0) sel.value = keep;
    var total = skus.reduce(function (a, k) { return a + reclaim.inactive[k].length; }, 0);
    $("reclaimLead").textContent = L.num(total) + " license assignments with no activity in the " + reclaim.days + " days before " + reclaim.reference +
      ". Check each person before removing: service accounts, people on leave and executives with assistants often look inactive.";
    var list = reclaim.inactive[sel.value] || [];
    $("reclaimTable").querySelector("tbody").innerHTML = list.slice(0, 500).map(function (u) {
      return "<tr><td>" + L.esc(u.name) + "</td><td>" + L.esc(u.upn) + "</td><td>" + L.esc(u.last) + "</td></tr>";
    }).join("") + (list.length > 500 ? '<tr><td colspan="3" class="hint">Showing 500 of ' + L.num(list.length) + "; the download has everyone.</td></tr>" : "");
  }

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
      t += renewalText(res.saveAnnual);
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
    window.LabLinks.render($("related"), "m365-licenses", { rows: rows });
    persist();
  }

  $("buffer").addEventListener("input", update);
  $("renewal").addEventListener("input", update);
  $("reclaimSku").addEventListener("change", renderReclaim);
  $("reclaimClear").addEventListener("click", function () { reclaim = null; persist(); renderReclaim(); });
  $("reclaimCsv").addEventListener("click", function () {
    if (!reclaim) return;
    var out = [["License", "Name", "User", "Last activity"]];
    Object.keys(reclaim.inactive).forEach(function (k) { reclaim.inactive[k].forEach(function (u) { out.push([k, u.name, u.upn, u.last]); }); });
    L.csv("m365-reclaim-list.csv", out);
  });
  $("csvFile").addEventListener("change", function () {
    var f = this.files && this.files[0];
    if (!f) return;
    if (f.size > 50 * 1024 * 1024) { $("importStatus").textContent = "That file is over 50 MB."; return; }
    var reader = new FileReader();
    reader.onload = function () {
      var C = window.LabCsv, r = C.records(String(reader.result));
      var out = M.fromUsage(r.records, r.headers, C, rows, { days: Number($("days").value), fresh: document.querySelector('input[name="importMode"]:checked').value === "fresh" });
      if (out.error) { $("importStatus").textContent = out.error + " Headers seen: " + r.headers.slice(0, 8).join(", ") + "."; return; }
      rows = out.rows;
      bar.markOwn();
      reclaim = out.noActivityCol ? null : { reference: out.reference, days: out.days, inactive: out.inactive };
      renderRows();
      update();
      renderReclaim();
      var msg = "Read " + L.num(out.users) + " licensed users across " + out.products + " licenses";
      msg += out.noActivityCol ? ". The file has no activity date, so every assigned user counts as active." : ", active within " + out.days + " days of " + out.reference + ".";
      if (document.querySelector('input[name="importMode"]:checked').value === "fresh") msg += " Purchased is set to assigned; enter the seats you actually bought to see unassigned waste.";
      if (out.added.length) msg += " Added " + out.added.length + " new " + (out.added.length === 1 ? "license" : "licenses") + " at $0: set their prices.";
      if (out.skippedFree.length) msg += " Skipped free or trial licenses: " + out.skippedFree.slice(0, 3).join(", ") + (out.skippedFree.length > 3 ? " and more" : "") + ".";
      $("importStatus").textContent = msg;
    };
    reader.onerror = function () { $("importStatus").textContent = "Could not read that file."; };
    reader.readAsText(f);
    this.value = "";
  });
  $("sampleCsv").addEventListener("click", function () {
    var out = [["Report Refresh Date", "User Principal Name", "Display Name", "Is Deleted", "Last Activity Date", "Assigned Products"]];
    var first = ["Alex", "Blair", "Casey", "Drew", "Emery", "Finley", "Gray", "Harper", "Indy", "Jules"];
    var today = new Date(), iso = function (d) { return d.toISOString().slice(0, 10); };
    for (var i = 0; i < 60; i++) {
      var n = first[i % 10] + " Sample" + (i + 1);
      var daysAgo = i % 7 === 0 ? 140 : i % 11 === 0 ? 0 : i % 4;
      var last = daysAgo === 0 && i % 11 === 0 ? "" : iso(new Date(today - daysAgo * 86400000));
      var prod = i < 8 ? "MICROSOFT 365 E5" : "MICROSOFT 365 E3";
      if (i % 5 === 0) prod += "+MICROSOFT 365 COPILOT";
      if (i % 13 === 0) prod += "+VISIO PLAN 2";
      out.push([iso(today), "user" + (i + 1) + "@example.com", n, "False", last, prod]);
    }
    L.csv("sample-m365-active-users.csv", out);
  });
  $("addRow").addEventListener("click", function () {
    rows.push(M.clean({ sku: "New license " + (rows.length + 1), price: 10, purchased: 10, assigned: 10, active: 10, downgrade: 0, to: "" }));
    renderRows();
    update();
    var trs = $("licTable").querySelectorAll("tbody tr");
    trs[trs.length - 1].querySelector("input").focus();
  });
  var bar = window.LabCompany.bar($("demoBar"), {
    tool: "m365-licenses",
    clear: function () { rows = []; reclaim = null; $("renewal").value = ""; renderRows(); update(); renderReclaim(); $("status").textContent = "No licenses yet. Import the usage report or add licenses below."; },
    demo: function () { rows = M.DEMO.map(M.clean); reclaim = null; renderRows(); update(); renderReclaim(); $("status").textContent = "Demo licenses loaded."; }
  });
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
  L.sharedBanner($("shareBanner"), !!shared);
  L.toolbar($("shareBar"), function () { return { rows: rows, buffer: $("buffer").value, renewal: $("renewal").value }; }, { shareNote: "the reclaim list and user names are left out." });
  renderRows();
  update();
  renderReclaim();
})();
