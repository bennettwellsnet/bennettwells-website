/* Service Desk Staffing Calculator: the page. */
(function () {
  "use strict";
  var S = window.DeskStaffing, L = window.Lab;
  var KEY = "bw.deskStaffing.v1";
  var $ = function (id) { return document.getElementById(id); };
  var FIELDS = ["phone.volume", "phone.aht", "phone.slPct", "phone.slSec", "chat.volume", "chat.aht", "chat.slPct", "chat.slSec", "chat.concurrency",
    "tickets.volume", "tickets.aht", "days", "hours", "open", "shrinkage", "fteHours", "current", "salary", "deflect", "profile"];
  var custom = [];

  function get(obj, path) { return path.split(".").reduce(function (o, k) { return o == null ? o : o[k]; }, obj); }
  function set(obj, path, v) {
    var parts = path.split("."), o = obj;
    for (var i = 0; i < parts.length - 1; i++) { if (!o[parts[i]]) o[parts[i]] = {}; o = o[parts[i]]; }
    o[parts[parts.length - 1]] = v;
  }

  function fill(src) {
    FIELDS.forEach(function (f) { var v = get(src, f); if (v != null) $(f).value = v; });
    if (Array.isArray(src.custom)) custom = src.custom.slice();
  }
  function read() {
    var o = {};
    FIELDS.forEach(function (f) { set(o, f, f === "profile" ? $(f).value : L.readNum($(f), get(S.DEMO, f))); });
    o.custom = custom.slice();
    return o;
  }
  function hourLabel(h) { var ap = h < 12 ? "am" : "pm", x = h % 12 || 12; return x + ap; }
  function renderCustom() {
    var show = $("profile").value === "custom";
    $("customWrap").hidden = !show;
    if (!show) return;
    var hrs = L.readNum($("hours"), 10), open = L.readNum($("open"), 8);
    var base = S.profile(S.clean(Object.assign({}, read(), { profile: "morning" })));
    while (custom.length < hrs) custom.push(Math.round((base[custom.length] || 0.1) * 100));
    var grid = $("customGrid");
    grid.textContent = "";
    for (var h = 0; h < hrs; h++) {
      (function (i) {
        var d = document.createElement("div");
        d.innerHTML = '<label for="cu' + i + '">' + hourLabel((open + i) % 24) + '</label><input id="cu' + i + '" type="number" min="0" max="100" step="1">';
        var inp = d.querySelector("input");
        inp.value = custom[i];
        inp.addEventListener("input", function () { custom[i] = Number(inp.value) || 0; update(); });
        grid.appendChild(d);
      })(h);
    }
  }

  fill(S.DEMO);
  var shared = L.readShared();
  var saved = shared || L.load(KEY, null);
  if (saved) fill(saved);

  function update() {
    var input = read();
    var p = S.plan(input);
    L.save(KEY, input);

    if (p.contacts === 0) {
      $("verdictHead").textContent = "Enter some calls, chats or tickets.";
      $("verdictText").textContent = "";
    } else {
      $("verdictHead").textContent = p.fteHire + (p.fteHire === 1 ? " technician" : " technicians") + " to hit the targets";
      var t = "The workload comes to " + L.num(p.fte, 1) + " FTEs after " + L.num(p.s.shrinkage) + "% shrinkage" + (p.s.deflect ? " and " + L.num(p.s.deflect) + "% self-service" : "") + ". ";
      t += "At the busiest hour, " + p.floorPeak + (p.floorPeak === 1 ? " tech needs" : " techs need") + " to be on the desk. ";
      if (p.gap > 0) t += "With " + p.s.current + " today, the desk is short " + p.gap + (p.gap === 1 ? " person" : " people") + ", so expect missed answer targets and a growing ticket backlog.";
      else if (p.gap < 0) t += "With " + p.s.current + " today, the desk has room for " + -p.gap + " more " + (-p.gap === 1 ? "person's" : "people's") + " worth of projects or a second tier.";
      else t += "The " + p.s.current + " techs on the desk today are the right number, with no slack for growth.";
      $("verdictText").textContent = t;
    }

    $("stats").innerHTML = [
      ["FTEs needed", L.num(p.fte, 1), "hire " + p.fteHire, ""],
      ["Hiring gap", (p.gap > 0 ? "+" : "") + p.gap, "vs " + p.s.current + " today", p.gap > 0 ? "bad" : p.gap < 0 ? "good" : ""],
      ["Peak hour", String(p.floorPeak), "techs on the desk", ""],
      ["Live answer rate", L.pct(p.peak.sl), "at peak, target " + L.pct(p.peak.target), p.peak.erlangs > 0 && p.peak.sl < p.peak.target ? "bad" : "good"],
      ["Cost per contact", L.money(p.costPerContact, 2), L.num(p.contacts) + " a week", ""]
    ].map(function (x) {
      return '<div class="stat ' + x[3] + '"><div class="k">' + x[0] + '</div><div class="v">' + L.esc(x[1]) + '</div><div class="s">' + L.esc(x[2]) + "</div></div>";
    }).join("");

    var c = S.curve(input);
    if (c.length) {
      L.barChart($("slChart"), {
        labels: c.map(function (x) { return x.agents + (x.agents === 1 ? " tech" : " techs"); }),
        series: [{ name: "Answered in target", color: "#1a3560", values: c.map(function (x) { return x.sl * 100; }) }],
        line: { name: "Target", color: "#b91c1c", values: c.map(function () { return p.peak.target * 100; }) },
        format: function (v) { return Math.round(v) + "%"; },
        height: 220
      });
      L.legend($("slLegend"), [{ name: "Answered within " + p.peak.tSec + " seconds", color: "#1a3560" }, { name: "Target (dashed)", color: "#b91c1c" }]);
      $("slNote").textContent = "Phone and chat combined, before tickets are added. " + p.peak.agents + " techs on live contacts meet the target at " + L.pct(p.peak.occupancy) + " occupancy.";
    } else {
      $("slChart").textContent = "";
      $("slLegend").textContent = "";
      $("slNote").textContent = "No calls or chats entered.";
    }

    var hr = S.hourly(input);
    L.barChart($("hourChart"), {
      labels: hr.need.map(function (x) { return hourLabel(x.hour); }),
      series: [{ name: "Techs needed", color: "#1a3560", values: hr.need.map(function (x) { return x.need; }) }],
      integer: true,
      line: { name: "Scheduled", color: "#c9a84c", values: hr.cover },
      format: function (v) { return String(Math.round(v)); },
      height: 220
    });
    L.legend($("hourLegend"), [{ name: "Techs needed on the desk", color: "#1a3560" }, { name: "Covered by the shift plan (dashed)", color: "#c9a84c" }]);
    $("shiftTable").querySelector("tbody").innerHTML = hr.shifts.map(function (x) {
      return "<tr><td>" + hourLabel(x.start) + " to " + hourLabel(x.end) + '</td><td class="num">' + x.people + "</td></tr>";
    }).join("") || '<tr><td colspan="2" class="empty">No contacts, no shifts.</td></tr>';
    $("shiftNote").textContent = hr.perDay
      ? "Covering every open hour at the answer target takes " + hr.perDay + " people a day on " + hr.shiftLength + "-hour shifts, about " + L.num(hr.fteForShifts, 1) +
        " FTEs after shrinkage, against " + L.num(p.fte, 1) + " for the workload alone. " + (hr.fteForShifts > p.fte * 1.15
          ? "The gap is the cost of staffing quiet hours; a looser target outside the peak, or one person covering both phone and tickets, closes it."
          : "The shift plan and the workload agree.")
      : "";

    window.LabLinks.render($("related"), "desk-staffing", {});
    var s = p.s, total = p.workHours || 1;
    var rows = [
      ["Phone", s.phone.volume, s.phone.volume * s.phone.aht / 60],
      ["Chat", s.chat.volume, s.chat.volume * s.chat.aht / s.chat.concurrency / 60],
      ["Tickets and email", s.tickets.volume, p.ticketHours]
    ];
    $("workTable").querySelector("tbody").innerHTML = rows.map(function (r) {
      return "<tr><td>" + r[0] + '</td><td class="num">' + L.num(r[1]) + '</td><td class="num">' + L.num(r[2], 1) + '</td><td class="num">' + L.pct(r[2] / total) + "</td></tr>";
    }).join("") + '<tr><td><strong>Total</strong></td><td class="num"><strong>' + L.num(p.contacts) + '</strong></td><td class="num"><strong>' + L.num(p.workHours, 1) + "</strong></td><td></td></tr>";
  }

  FIELDS.forEach(function (f) { $(f).addEventListener(f === "profile" ? "change" : "input", function () { if (f === "profile" || f === "hours" || f === "open") renderCustom(); update(); }); });
  window.LabCompany.bar($("demoBar"), {
    tool: "desk-staffing",
    clear: function () {
      var blank = JSON.parse(JSON.stringify(S.DEMO));
      blank.phone.volume = 0; blank.chat.volume = 0; blank.tickets.volume = 0; blank.current = 0; blank.deflect = 0;
      custom = []; fill(blank); renderCustom(); update();
    },
    demo: function () { custom = []; fill(S.DEMO); renderCustom(); update(); }
  });
  L.navToggle();
  L.sharedBanner($("shareBanner"), !!shared);
  L.toolbar($("shareBar"), read);
  renderCustom();
  update();
})();
