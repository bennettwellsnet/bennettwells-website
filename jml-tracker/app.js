/* Joiner, Mover, Leaver Tracker: the page. */
(function () {
  "use strict";
  var J = window.JML, L = window.Lab;
  var KEY = "bw.jmlTracker.v1";
  var $ = function (id) { return document.getElementById(id); };
  var STATUS = {
    "on-time": ["ok", "On time"], "late": ["warn", "Late"], "overdue": ["bad", "Overdue"], "upcoming": ["mute", "Upcoming"]
  };
  var OVERALL = { "closed": ["ok", "Closed"], "closed-late": ["warn", "Closed late"], "overdue": ["bad", "Overdue"], "open": ["info", "Open"] };

  var shared = L.readShared();
  var saved = shared || L.load(KEY, null);
  // Older saves were a bare array of requests; newer ones carry custom checklists too.
  var savedReqs = Array.isArray(saved) ? saved : saved && Array.isArray(saved.reqs) ? saved.reqs : null;
  // A saved copy of an older demo is replaced by the current one; the visitor's own data never is.
  var inDemo = !window.LabCompany || window.LabCompany.getMode("jml-tracker") === "demo";
  if (!shared && inDemo && savedReqs && !(saved && saved.demoVersion === J.DEMO_VERSION)) savedReqs = null;
  var tpls = J.cleanTemplates(saved && !Array.isArray(saved) && saved.templates ? saved.templates : null);
  var editing = false;
  var reqs = savedReqs ? savedReqs.filter(valid) : J.demo(Date.now());
  var openIds = {};
  var PAGE = 20, shown = PAGE;

  function valid(r) { return r && J.TEMPLATES[r.type] && !isNaN(Date.parse(r.effective)) && typeof r.name === "string"; }
  function persist() {
    var demoNow = !window.LabCompany || window.LabCompany.getMode("jml-tracker") === "demo";
    L.save(KEY, { reqs: reqs, templates: tpls, demoVersion: demoNow ? J.DEMO_VERSION : null });
  }

  function fmt(ms) {
    return new Date(ms).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  }
  function fmtDate(iso) {
    return new Date(iso).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  }
  function hours(h) {
    if (h < 1) return Math.max(1, Math.round(h * 60)) + " min";
    if (h < 48) return Math.round(h) + " h";
    return Math.round(h / 24) + " days";
  }
  function offsetText(o) {
    if (o === 0) return "at the time";
    var a = Math.abs(o), unit = a % 24 === 0 && a >= 24 ? (a / 24) + (a === 24 ? " day" : " days") : a + (a === 1 ? " hour" : " hours");
    return unit + (o < 0 ? " before" : " after");
  }
  function pill(pair) { return '<span class="pill ' + pair[0] + '">' + pair[1] + "</span>"; }

  var OWNERS = ["HR", "Manager", "IT", "Facilities", "Security"];
  function renderRules() {
    $("editRules").textContent = editing ? "Done editing" : "Edit checklists";
    $("resetRules").hidden = !editing;
    if (editing) return renderEditor();
    $("rules").innerHTML = J.TYPES.map(function (t) {
      return '<div class="rule-group"><h4>' + t + "</h4><ul>" + J.TEMPLATES[t].map(function (x) {
        return "<li><span>" + L.esc(x.task) + (x.critical ? ' <span class="pill bad">Access</span>' : "") + "</span><span>" + offsetText(x.offset) + "</span></li>";
      }).join("") + "</ul></div>";
    }).join("");
  }

  function renderEditor() {
    var box = $("rules");
    box.textContent = "";
    J.TYPES.forEach(function (type) {
      var g = document.createElement("div");
      g.className = "rule-group";
      g.innerHTML = "<h4>" + type + '</h4><p class="hint">Hours before (negative) or after the effective time.</p>';
      tpls[type].forEach(function (x, i) {
        var row = document.createElement("div");
        row.className = "rule-edit";
        row.innerHTML = '<input type="text" maxlength="100" aria-label="Task">' +
          '<select aria-label="Owner">' + OWNERS.map(function (o) { return "<option>" + o + "</option>"; }).join("") + "</select>" +
          '<input type="number" min="-2000" max="2000" step="1" aria-label="Hours from the effective time">' +
          '<label class="check" title="Removes access"><input type="checkbox"> Access</label>' +
          '<button type="button" class="icon-btn" aria-label="Remove task">&times;</button>';
        var els = row.querySelectorAll("input, select");
        els[0].value = x.task; els[1].value = x.owner; els[2].value = x.offset; els[3].checked = x.critical;
        els[0].addEventListener("input", function () { x.task = els[0].value || "Untitled task"; update(); });
        els[1].addEventListener("change", function () { x.owner = els[1].value; update(); });
        els[2].addEventListener("input", function () { var v = Number(els[2].value); if (isFinite(v)) { x.offset = Math.round(v); update(); } });
        els[3].addEventListener("change", function () { x.critical = els[3].checked; update(); });
        row.querySelector(".icon-btn").addEventListener("click", function () { tpls[type].splice(i, 1); renderEditor(); update(); });
        g.appendChild(row);
      });
      var add = document.createElement("button");
      add.type = "button";
      add.className = "btn small ghost";
      add.textContent = "Add a " + type.toLowerCase() + " task";
      add.addEventListener("click", function () {
        tpls[type].push({ id: type.charAt(0).toLowerCase() + "-c" + Date.now().toString(36), task: "New task", owner: "IT", offset: 24, critical: false });
        renderEditor();
        update();
        var inputs = g.parentNode.querySelectorAll(".rule-group")[J.TYPES.indexOf(type)].querySelectorAll('.rule-edit input[type="text"]');
        if (inputs.length) { inputs[inputs.length - 1].focus(); inputs[inputs.length - 1].select(); }
      });
      g.appendChild(add);
      box.appendChild(g);
    });
  }

  function update() {
    var now = Date.now();
    var s = J.summarize(reqs, now, tpls);

    var head, text;
    if (!reqs.length) {
      head = "The board is empty.";
      text = "Add a request on the left, or reset to the demo board.";
    } else {
      head = s.findings.length
        ? s.findings.length + (s.findings.length === 1 ? " audit finding" : " audit findings") + " and " + s.totals.overdue + " overdue " + (s.totals.overdue === 1 ? "task" : "tasks")
        : s.totals.overdue ? s.totals.overdue + " overdue " + (s.totals.overdue === 1 ? "task" : "tasks") + ", no audit findings" : "Everything is on track";
      text = L.pct(s.onTimeRate) + " of finished tasks were done on time across " + reqs.length + (reqs.length === 1 ? " request. " : " requests. ");
      if (s.readyOnDayOne != null) text += L.pct(s.readyOnDayOne) + " of new hires were ready on day one" + (s.avgReadyHours > 0 ? ", and the rest waited " + hours(s.avgReadyHours) + " on average. " : ". ");
      if (s.findings.length) {
        var worst = s.findings.slice().sort(function (a, b) { return b.task.lateBy - a.task.lateBy; })[0];
        text += "Worst: " + worst.review.req.name + "'s \u201c" + worst.task.def.task + "\u201d ran " + hours(worst.task.lateBy) + " past due.";
      }
    }
    $("verdictHead").textContent = head;
    $("verdictText").textContent = text;

    $("stats").innerHTML = [
      ["On time", L.pct(s.onTimeRate), "of finished tasks", s.onTimeRate >= 0.95 ? "good" : s.onTimeRate >= 0.85 ? "warn" : "bad"],
      ["Overdue", String(s.totals.overdue), "open tasks past due", s.totals.overdue ? "bad" : "good"],
      ["Findings", String(s.findings.length), "late access removal", s.findings.length ? "bad" : "good"],
      ["Day-one ready", s.readyOnDayOne == null ? "-" : L.pct(s.readyOnDayOne), "of new hires", s.readyOnDayOne == null ? "" : s.readyOnDayOne >= 0.9 ? "good" : "warn"],
      ["Open requests", String(s.openRequests), "of " + reqs.length, ""]
    ].map(function (x) {
      return '<div class="stat ' + x[3] + '"><div class="k">' + x[0] + '</div><div class="v">' + L.esc(x[1]) + '</div><div class="s">' + L.esc(x[2]) + "</div></div>";
    }).join("");

    var series = [
      { name: "On time", color: "#10b981", key: "onTime" }, { name: "Late", color: "#f59e0b", key: "late" },
      { name: "Overdue", color: "#ef4444", key: "overdue" }, { name: "Upcoming", color: "#cbd5e1", key: "upcoming" }
    ];
    L.barChart($("typeChart"), {
      labels: J.TYPES.map(function (t) { return t + "s (" + s.byType[t].requests + ")"; }),
      series: series.map(function (se) { return { name: se.name, color: se.color, values: J.TYPES.map(function (t) { return s.byType[t][se.key]; }) }; }),
      integer: true,
      format: function (v) { return String(Math.round(v)); },
      height: 220
    });
    L.legend($("typeLegend"), series);

    var vol = J.volume(reqs, now);
    L.barChart($("volChart"), {
      labels: vol.map(function (m) { return m.label + (m.future ? "*" : ""); }),
      series: [
        { name: "Joiners", color: "#1a3560", values: vol.map(function (m) { return m.Joiner; }) },
        { name: "Movers", color: "#c9a84c", values: vol.map(function (m) { return m.Mover; }) },
        { name: "Leavers", color: "#64748b", values: vol.map(function (m) { return m.Leaver; }) }
      ],
      integer: true,
      format: function (v) { return String(Math.round(v)); },
      height: 230
    });
    L.legend($("volLegend"), [{ name: "Joiners", color: "#1a3560" }, { name: "Movers", color: "#c9a84c" }, { name: "Leavers", color: "#64748b" }]);
    var peak = vol.reduce(function (a, m) { return m.Joiner > a.Joiner ? m : a; }, vol[0]);
    var quiet = vol.reduce(function (a, m) { return m.Joiner < a.Joiner ? m : a; }, vol[0]);
    var P = J.DEMO_PLAN, demoMode = window.LabCompany && window.LabCompany.getMode("jml-tracker") === "demo";
    $("volNote").textContent = (demoMode
      ? "The demo assumes " + L.pct(P.turnover) + " yearly turnover (" + Math.round(P.people * P.turnover) + " leavers) and " + L.pct(P.hiring) + " hiring (" + Math.round(P.people * P.hiring) + " joiners) at " + L.num(P.people) + " people. Leavers are steady; hiring comes in waves, a January budget wave and new graduates from June to August. "
      : "") + (peak.Joiner ? "The busiest hiring month here is " + peak.label + " with " + peak.Joiner + " joiners, against " + quiet.Joiner + " in " + quiet.label + ". Order laptops and licenses ahead of the waves, not month by month. " : "") + "* = scheduled, not finished.";

    L.barChart($("trendChart"), {
      labels: s.trend.map(function (m) { return m.label + " (" + m.requests + ")"; }),
      series: [{ name: "Tasks on time", color: "#1a3560", values: s.trend.map(function (m) { return m.onTimeRate == null ? 0 : m.onTimeRate * 100; }) }],
      line: { name: "Ready on day one", color: "#c9a84c", values: s.trend.map(function (m) { return m.readyRate == null ? null : m.readyRate * 100; }) },
      format: function (v) { return Math.round(v) + "%"; },
      height: 200
    });
    L.legend($("trendLegend"), [{ name: "Finished tasks done on time", color: "#1a3560" }, { name: "New hires ready on day one (dashed)", color: "#c9a84c" }]);

    var allFindings = s.findings.slice().sort(function (a, b) { return Date.parse(b.review.req.effective) - Date.parse(a.review.req.effective); });
    var moreFindings = allFindings.length > 8 ? allFindings.length - 8 : 0;
    $("findings").innerHTML = allFindings.length ? allFindings.slice(0, 8).map(function (f) {
      var r = f.review.req;
      return '<div class="finding"><span><strong>' + L.esc(r.name) + "</strong> · " + r.type + " · " + L.esc(f.task.def.task) + "</span><span>" +
        pill(STATUS[f.task.status]) + " " + hours(f.task.lateBy) + " past due</span></div>";
    }).join("") + (moreFindings ? '<p class="hint">And ' + moreFindings + " more, newest first above. The audit log download has all of them.</p>" : "") : '<p class="empty">No late access removals. This is what an auditor wants to see.</p>';

    renderBoard(s, now);
    window.LabLinks.render($("related"), "jml-tracker", {});
    if (!editing) renderRules();
    persist();
  }

  function renderBoard(s, now) {
    var ft = $("fType").value, onlyOpen = $("fOpen").checked;
    var list = s.reviews.filter(function (rv) { return (!ft || rv.req.type === ft) && (!onlyOpen || !rv.finished); });
    list.sort(function (a, b) {
      var rank = { overdue: 0, open: 1, "closed-late": 2, closed: 3 };
      return rank[a.overall] - rank[b.overall] || Date.parse(a.req.effective) - Date.parse(b.req.effective);
    });
    var board = $("board");
    board.textContent = "";
    var total = list.length;
    $("moreRow").hidden = total <= shown;
    $("boardCount").textContent = total > shown ? "Showing " + shown + " of " + L.num(total) : "";
    if (!list.length) { board.innerHTML = '<p class="empty">No requests match.</p>'; return; }
    list.slice(0, shown).forEach(function (rv) {
      var r = rv.req, d = document.createElement("details");
      d.className = "req";
      if (openIds[r.id]) d.open = true;
      var done = rv.tasks.filter(function (t) { return t.done != null; }).length;
      d.innerHTML = '<summary><span class="who"><strong>' + L.esc(r.name) + "</strong><span>" + L.esc(r.dept || "") + '</span></span><span class="type">' + r.type +
        '</span><span class="when">' + fmtDate(r.effective) + "</span><span>" + pill(OVERALL[rv.overall]) + '</span><span class="prog">' + done + "/" + rv.tasks.length + "</span></summary>";
      var ul = document.createElement("ul");
      ul.className = "tasks";
      rv.tasks.forEach(function (t) {
        var li = document.createElement("li");
        var id = "t-" + r.id + "-" + t.def.id;
        var extra = t.status === "late" || t.status === "overdue" ? " " + hours(t.lateBy) : "";
        li.innerHTML = '<input type="checkbox" id="' + L.esc(id) + '"' + (t.done != null ? " checked" : "") + '><label for="' + L.esc(id) + '">' + L.esc(t.def.task) +
          (t.def.critical ? ' <span class="pill bad">Access</span>' : "") + '</label><span class="owner">' + t.def.owner + '</span><span class="due">' +
          (t.done != null ? "Done " + fmt(t.done) : "Due " + fmt(t.due)) + "</span><span>" + pill(STATUS[t.status]) + extra + "</span>";
        li.querySelector("input").addEventListener("change", function (e) {
          if (!r.done) r.done = {};
          if (e.target.checked) r.done[t.def.id] = new Date().toISOString(); else delete r.done[t.def.id];
          openIds[r.id] = true;
          update();
        });
        ul.appendChild(li);
      });
      d.appendChild(ul);
      var act = document.createElement("div");
      act.className = "req-actions";
      act.innerHTML = '<button type="button" class="btn small ghost">Remove request</button>';
      act.querySelector("button").addEventListener("click", function () {
        reqs = reqs.filter(function (x) { return x !== r; });
        update();
      });
      d.appendChild(act);
      d.addEventListener("toggle", function () { openIds[r.id] = d.open; });
      board.appendChild(d);
    });
  }

  function setDateLabel() {
    $("rDateLabel").textContent = { Joiner: "Start date", Mover: "Move date", Leaver: "Last day" }[$("rType").value];
    $("rTime").value = $("rType").value === "Leaver" ? "17:00" : "09:00";
  }

  var today = new Date();
  today.setDate(today.getDate() + 7);
  $("rDate").value = today.getFullYear() + "-" + String(today.getMonth() + 1).padStart(2, "0") + "-" + String(today.getDate()).padStart(2, "0");
  $("rType").addEventListener("change", setDateLabel);
  $("newReq").addEventListener("submit", function (e) {
    e.preventDefault();
    var name = $("rName").value.trim();
    var when = new Date($("rDate").value + "T" + ($("rTime").value || "09:00"));
    if (!name || isNaN(when.getTime())) { $("formStatus").textContent = "Enter a name and a date."; return; }
    var r = { id: "r-" + Date.now().toString(36), name: name.slice(0, 60), dept: $("rDept").value.trim().slice(0, 40), type: $("rType").value, effective: when.toISOString(), done: {} };
    reqs.push(r);
    openIds[r.id] = true;
    if (typeof bar !== "undefined") bar.markOwn();
    $("rName").value = "";
    $("formStatus").textContent = r.type + " request added for " + r.name + ".";
    update();
  });
  $("fType").addEventListener("change", function () { shown = PAGE; update(); });
  $("fOpen").addEventListener("change", function () { shown = PAGE; update(); });
  $("showMore").addEventListener("click", function () { shown += PAGE; update(); });
  var bar = window.LabCompany.bar($("demoBar"), {
    tool: "jml-tracker",
    clear: function () { reqs = []; openIds = {}; update(); $("status").textContent = "The board is empty. Add a request on the left."; },
    demo: function () { reqs = J.demo(Date.now()); openIds = {}; update(); $("status").textContent = "Demo board loaded."; }
  });
  $("exportCsv").addEventListener("click", function () {
    var now = Date.now(), rows = [["Person", "Department", "Type", "Effective", "Task", "Owner", "Access removal", "Due", "Done", "Status", "Hours late"]];
    reqs.forEach(function (r) {
      J.review(r, now, tpls).tasks.forEach(function (t) {
        rows.push([r.name, r.dept || "", r.type, r.effective, t.def.task, t.def.owner, t.def.critical ? "Yes" : "No", new Date(t.due).toISOString(),
          t.done ? new Date(t.done).toISOString() : "", t.status, t.lateBy ? Math.round(t.lateBy * 10) / 10 : 0]);
      });
    });
    L.csv("jml-audit-log.csv", rows);
    $("status").textContent = "Audit log downloaded.";
  });

  L.navToggle();
  L.sharedBanner($("shareBanner"), !!shared);
  L.toolbar($("shareBar"), function () { return { reqs: reqs, templates: tpls }; }, { shareNote: "it includes the names on the board." });
  $("editRules").addEventListener("click", function () { editing = !editing; renderRules(); });
  $("resetRules").addEventListener("click", function () { tpls = J.cleanTemplates(null); renderRules(); update(); });
  renderRules();
  update();
  setInterval(update, 60000);
})();
