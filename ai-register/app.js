/* AI Tool Governance Register: the page. */
(function () {
  "use strict";
  var A = window.AIRegister, L = window.Lab;
  var KEY = "bw.aiRegister.v1";
  var $ = function (id) { return document.getElementById(id); };
  var LEVEL_COLOR = { Low: "#10b981", Medium: "#f59e0b", High: "#ef4444" };
  var STATUS_PILL = { "Approved": "ok", "Approved with limits": "info", "Under review": "warn", "Blocked": "bad" };

  var shared = L.readShared();
  var saved = shared || L.load(KEY, null);
  var rows = saved && Array.isArray(saved) ? saved.map(A.clean) : A.DEMO.map(A.clean);
  function persist() { L.save(KEY, rows); }

  function opts(sel, list) {
    sel.textContent = "";
    list.forEach(function (v) { var o = document.createElement("option"); o.textContent = v; sel.appendChild(o); });
  }

  function renderControls() {
    $("controls").innerHTML = A.CONTROLS.map(function (c) {
      return '<label class="ctl"><input type="checkbox" id="c-' + c.id + '"> ' + L.esc(c.label) + '<span class="pts">' + c.points + " pts if missing</span></label>";
    }).join("");
    $("pointsList").innerHTML = A.CONTROLS.map(function (c) { return "<li>" + L.esc(c.label) + ": " + c.points + " points if missing</li>"; }).join("");
  }

  function readForm() {
    var r = {
      name: $("fName").value.trim(), use: $("fUse").value.trim(), status: $("fStatus").value, data: $("fData").value,
      owner: $("fOwner").value.trim(), review: $("fReview").value,
      seats: L.readNum($("fSeats"), 0), price: L.readNum($("fPrice"), 0), active: L.readNum($("fActive"), 0)
    };
    A.CONTROLS.forEach(function (c) { r[c.id] = $("c-" + c.id).checked; });
    return A.clean(r);
  }

  function fillForm(r, idx) {
    $("fName").value = r ? r.name : "";
    $("fUse").value = r ? r.use : "";
    $("fStatus").value = r ? r.status : "Under review";
    $("fData").value = r ? r.data : "Internal";
    $("fOwner").value = r ? r.owner : "";
    $("fReview").value = r ? r.review : "";
    $("fSeats").value = r ? r.seats : 0;
    $("fPrice").value = r ? r.price : 0;
    $("fActive").value = r ? r.active : 0;
    A.CONTROLS.forEach(function (c) { $("c-" + c.id).checked = r ? r[c.id] : false; });
    $("editIndex").value = idx == null ? -1 : idx;
    var editing = idx != null && idx >= 0;
    $("editorTitle").textContent = editing ? "Edit " + r.name : "Add a tool";
    $("saveBtn").textContent = editing ? "Save changes" : "Add to the register";
    $("cancelEdit").hidden = !editing;
  }

  function update() {
    var today = Date.now();
    var reg = A.register(rows, today);

    if (!rows.length) {
      $("verdictHead").textContent = "The register is empty.";
      $("verdictText").textContent = "Add the AI tools people use, approved or not.";
    } else {
      var head = reg.shadowUsers
        ? L.num(reg.shadowUsers) + " people use AI tools that are not approved"
        : reg.high ? reg.high + " high-risk " + (reg.high === 1 ? "tool" : "tools") + " in the register" : "No shadow AI and no high-risk tools";
      $("verdictHead").textContent = head;
      var t = reg.approved + " of " + rows.length + " tools are approved. ";
      var top = reg.ranked[0];
      if (top && top.level === "High") t += top.row.name + " scores highest at " + top.score + ": " + top.missing.slice(0, 2).map(function (m) { return m.gap; }).join(", ") + (top.missing.length > 2 ? " and more" : "") + ". ";
      if (reg.annual) t += "Paid AI seats cost " + L.money(reg.annual) + " a year, with " + L.money(reg.idleCost) + " on seats nobody is using.";
      $("verdictText").textContent = t;
    }

    $("stats").innerHTML = [
      ["Tools", String(rows.length), reg.approved + " approved", ""],
      ["High risk", String(reg.high), "score 50 or more", reg.high ? "bad" : "good"],
      ["Shadow AI", L.num(reg.shadowUsers), "users in " + reg.shadowTools + (reg.shadowTools === 1 ? " tool" : " tools"), reg.shadowUsers ? "bad" : "good"],
      ["Spend", L.moneyShort(reg.annual), L.moneyShort(reg.idleCost) + " idle", reg.idleCost > 0.25 * reg.annual ? "warn" : ""],
      ["Adoption", reg.adoption == null ? "-" : L.pct(reg.adoption), "of paid seats", reg.adoption != null && reg.adoption < 0.6 ? "warn" : ""],
      ["Reviews due", String(reg.reviewsDue), "overdue or missing", reg.reviewsDue ? "warn" : "good"]
    ].map(function (x) {
      return '<div class="stat ' + x[3] + '"><div class="k">' + x[0] + '</div><div class="v">' + L.esc(x[1]) + '</div><div class="s">' + L.esc(x[2]) + "</div></div>";
    }).join("");

    L.hbarChart($("riskChart"), {
      rows: reg.ranked.map(function (x) { return { label: x.row.name, value: x.score, color: LEVEL_COLOR[x.level] }; }),
      max: 100, format: function (v) { return String(Math.round(v)); }
    });
    L.legend($("riskLegend"), [{ name: "Low (under 25)", color: LEVEL_COLOR.Low }, { name: "Medium (25 to 49)", color: LEVEL_COLOR.Medium }, { name: "High (50+)", color: LEVEL_COLOR.High }]);

    var list = $("list");
    list.textContent = "";
    if (!reg.ranked.length) { list.innerHTML = '<p class="empty">No tools yet.</p>'; }
    reg.ranked.forEach(function (x) {
      var idx = reg.items.indexOf(x); // items keep the order of rows
      var r = x.row, div = document.createElement("div");
      div.className = "tool";
      var meta = [r.use, r.owner ? "Owner: " + r.owner : "", r.review ? "Review " + r.review : ""].filter(Boolean).map(L.esc).join(" · ");
      var money = r.seats ? r.seats + " seats × " + L.money(r.price) + " · " + r.active + " active (" + L.pct(x.adoption) + ")" : r.active ? r.active + " users, no paid seats" : "";
      div.innerHTML = '<div class="score ' + x.level + '">' + x.score + "<small>" + x.level + "</small></div>" +
        "<div><h4>" + L.esc(r.name) + '</h4><div class="meta">' + meta + (money ? "<br>" + L.esc(money) : "") + "</div>" +
        '<div class="tags"><span class="pill ' + STATUS_PILL[r.status] + '">' + r.status + '</span><span class="pill mute">' + r.data + " data</span>" +
        x.findings.map(function (f) { return '<span class="pill ' + f.kind + '">' + L.esc(f.text) + "</span>"; }).join("") + "</div>" +
        (x.missing.length ? '<div class="missing">Gaps: ' + x.missing.map(function (m) { return L.esc(m.gap); }).join(", ") + "</div>" : '<div class="missing">Every control in place.</div>') +
        '</div><div class="actions"><button type="button" class="btn small ghost" data-act="edit">Edit</button><button type="button" class="btn small ghost" data-act="del">Remove</button></div>';
      div.querySelector('[data-act="edit"]').addEventListener("click", function () {
        fillForm(rows[idx], idx);
        $("fName").focus();
      });
      div.querySelector('[data-act="del"]').addEventListener("click", function () {
        rows.splice(idx, 1);
        fillForm(null);
        update();
      });
      list.appendChild(div);
    });
    renderDocs(reg);
    window.LabLinks.render($("related"), "ai-register", { rows: rows });
    persist();
  }

  function orgName() {
    var v = $("orgName").value.trim();
    return v || (window.LabCompany.getMode("ai-register") === "demo" ? window.LabCompany.COMPANY.name : "");
  }

  function renderDocs(reg) {
    var sel = $("qTool"), keep = sel.value;
    sel.textContent = "";
    rows.forEach(function (r, i) { var o = document.createElement("option"); o.value = i; o.textContent = r.name; sel.appendChild(o); });
    if (keep !== "" && rows[keep]) sel.value = keep;
    else {
      var worst = reg.ranked.filter(function (x) { return x.row.status === "Under review"; })[0] || reg.ranked[0];
      if (worst) sel.value = reg.items.indexOf(worst);
    }
    $("qText").value = rows[sel.value] ? A.questionnaire(rows[sel.value]) : "";
    $("policyText").value = A.policy(rows, orgName());
    $("mapTable").querySelector("tbody").innerHTML = A.CONTROLS.map(function (c) {
      var missing = reg.items.filter(function (x) { return !x.row[c.id]; }).length;
      return "<tr><td>" + L.esc(c.label) + "</td><td>" + c.nist.join(", ") + "</td><td>" + c.iso.map(L.esc).join("<br>") + '</td><td class="num">' +
        (missing ? '<span class="pill ' + (missing > rows.length / 2 ? "bad" : "warn") + '">' + missing + "</span>" : '<span class="pill ok">0</span>') + "</td></tr>";
    }).join("");
  }

  opts($("fStatus"), A.STATUSES);
  opts($("fData"), A.DATA);
  renderControls();
  fillForm(null);

  $("editor").addEventListener("submit", function (e) {
    e.preventDefault();
    var r = readForm();
    if (!$("fName").value.trim()) { $("formStatus").textContent = "Give the tool a name."; return; }
    var idx = Number($("editIndex").value);
    if (idx >= 0 && rows[idx]) { rows[idx] = r; $("formStatus").textContent = r.name + " updated."; }
    else { rows.push(r); $("formStatus").textContent = r.name + " added."; }
    if (typeof bar !== "undefined") bar.markOwn();
    fillForm(null);
    update();
  });
  $("qTool").addEventListener("change", function () { $("qText").value = rows[this.value] ? A.questionnaire(rows[this.value]) : ""; });
  $("orgName").addEventListener("input", function () { $("policyText").value = A.policy(rows, orgName()); });
  $("qCopy").addEventListener("click", function () { L.copyText($("qText").value, $("qStatus")); });
  $("pCopy").addEventListener("click", function () { L.copyText($("policyText").value, $("pStatus")); });
  $("qDownload").addEventListener("click", function () {
    var r = rows[$("qTool").value];
    L.download("vendor-questions-" + (r ? r.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") : "tool") + ".txt", $("qText").value);
  });
  $("pDownload").addEventListener("click", function () { L.download("ai-acceptable-use-policy.md", $("policyText").value, "text/markdown"); });
  $("cancelEdit").addEventListener("click", function () { fillForm(null); $("formStatus").textContent = ""; });
  var bar = window.LabCompany.bar($("demoBar"), {
    tool: "ai-register",
    clear: function () { rows = []; fillForm(null); update(); $("status").textContent = "The register is empty. Add the AI tools your people use."; },
    demo: function () { rows = A.DEMO.map(A.clean); fillForm(null); update(); $("status").textContent = "Demo register loaded."; }
  });
  $("exportCsv").addEventListener("click", function () {
    var reg = A.register(rows, Date.now());
    var head = ["Tool", "Use", "Status", "Data allowed", "Owner", "Next review", "Seats", "Price per seat per month", "Active users", "Risk score", "Risk level", "Findings"]
      .concat(A.CONTROLS.map(function (c) { return c.label; }));
    var out = [head];
    reg.ranked.forEach(function (x) {
      var r = x.row;
      out.push([r.name, r.use, r.status, r.data, r.owner, r.review, r.seats, r.price, r.active, x.score, x.level, x.findings.map(function (f) { return f.text; }).join("; ")]
        .concat(A.CONTROLS.map(function (c) { return r[c.id] ? "Yes" : "No"; })));
    });
    L.csv("ai-tool-register.csv", out);
    $("status").textContent = "Register downloaded.";
  });

  L.navToggle();
  L.sharedBanner($("shareBanner"), !!shared);
  L.toolbar($("shareBar"), function () { return rows; });
  update();
})();
