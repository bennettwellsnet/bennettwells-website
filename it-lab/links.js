/*
 * Links between the IT operations tools. Each tool can read what the others
 * have saved in this browser (or their demo data) and turn it into a hint,
 * such as leavers in the JML Tracker whose licenses were never removed.
 * Exposed as window.LabLinks. Needs Lab and LabCompany, plus the calc.js of
 * whichever tools a page reads from.
 */
(function (root) {
  "use strict";
  var L = root.Lab, C = root.LabCompany;
  var DAY = 86400000;

  function src(tool) { return C.getMode(tool) === "own" ? "your " + C.TOOLS[tool].title : "the demo " + C.TOOLS[tool].title; }
  function saved(tool) { return L.load(C.TOOLS[tool].key, null); }
  function empty(tool, what) {
    return { to: tool, text: "Your " + C.TOOLS[tool].title + " has no " + what + " yet, so there is nothing to compare here. Load its demo or add your own." };
  }

  var read = {
    jml: function () {
      var J = root.JML;
      if (!J) return null;
      var s = saved("jml-tracker");
      var reqs = Array.isArray(s) ? s : s && Array.isArray(s.reqs) ? s.reqs : null;
      if (C.getMode("jml-tracker") === "demo" && !(s && s.demoVersion === J.DEMO_VERSION)) reqs = null;
      if (!reqs) reqs = J.demo(Date.now());
      var tpls = J.cleanTemplates(s && !Array.isArray(s) && s.templates ? s.templates : null);
      return { reqs: reqs, tpls: tpls, J: J };
    },
    m365: function () {
      var M = root.M365Licenses;
      if (!M) return null;
      var s = saved("m365-licenses");
      return { rows: (s && Array.isArray(s.rows) ? s.rows : M.DEMO).map(M.clean), M: M };
    },
    device: function () {
      var D = root.DeviceRefresh;
      if (!D) return null;
      var s = saved("device-refresh");
      var fleet = (s && Array.isArray(s.fleet) ? s.fleet : D.DEMO).map(D.clean);
      var st = s && s.settings ? s.settings : {};
      var settings = { start: Number(st.start) || 2027, years: Number(st.years) || 5, inflation: (Number(st.inflation) || 3) / 100, labor: st.labor != null ? Number(st.labor) : 75, cap: Number(st.cap) || 0 };
      return { fleet: fleet, settings: settings, D: D };
    },
    ai: function () {
      var A = root.AIRegister;
      if (!A) return null;
      var s = saved("ai-register");
      return { rows: (Array.isArray(s) ? s : A.DEMO).map(A.clean), A: A };
    },
    downtime: function () {
      var T = root.DowntimeCost;
      if (!T) return null;
      var s = saved("downtime-cost");
      return { rows: (s && Array.isArray(s.rows) ? s.rows : T.DEMO).map(T.clean), rate: s && s.rate != null ? Number(s.rate) : 55, T: T };
    }
  };

  // Base Microsoft 365 plans (not add-ons) and the most-assigned one.
  function basePlans(rows) {
    return rows.filter(function (r) { return /(microsoft|office) 365/i.test(r.sku) && !/copilot|teams|visio|project|phone|premium/i.test(r.sku); });
  }
  function mainPlan(rows) {
    var b = basePlans(rows);
    return b.sort(function (a, c) { return c.assigned - a.assigned; })[0] || null;
  }
  function avgLaptop(fleet) {
    var l = fleet.filter(function (f) { return /laptop/i.test(f.type) && f.count > 0; });
    var n = l.reduce(function (a, f) { return a + f.count; }, 0);
    return n ? l.reduce(function (a, f) { return a + f.cost * f.count; }, 0) / n : 0;
  }
  function upcoming(jml, type, days) {
    var now = Date.now();
    return jml.reqs.filter(function (r) { var t = Date.parse(r.effective); return r.type === type && t >= now && t <= now + days * DAY; });
  }
  function leaversWithLicenses(jml) {
    var now = Date.now();
    return jml.reqs.filter(function (r) {
      if (r.type !== "Leaver" || Date.parse(r.effective) > now) return false;
      var lic = (jml.tpls.Leaver || []).filter(function (t) { return /licen/i.test(t.task); });
      return lic.some(function (t) { return !(r.done && r.done[t.id]); });
    });
  }

  var BUILDERS = {
    "device-refresh": function (ctx) {
      var out = [], jml = read.jml();
      if (jml && !jml.reqs.length) out.push(empty("jml-tracker", "requests"));
      else if (jml) {
        var j = upcoming(jml, "Joiner", 90), cost = avgLaptop(ctx.fleet);
        out.push({ to: "jml-tracker", text: j.length
          ? j.length + (j.length === 1 ? " new hire starts" : " new hires start") + " in the next 90 days in " + src("jml-tracker") + "." + (cost ? " At about " + L.money(cost) + " a laptop, that is " + L.money(j.length * cost) + " of devices on top of the refresh plan." : " Add laptops to the fleet to price them.")
          : "No new hires start in the next 90 days in " + src("jml-tracker") + ", so growth adds nothing to this plan yet." });
      }
      if (ctx.first) {
        out.push({ to: "desk-staffing", text: L.num(ctx.first.outOfWarranty) + " devices (" + L.pct(ctx.first.inService ? ctx.first.outOfWarranty / ctx.first.inService : 0) + ") run past warranty in " + ctx.first.year + ". Older devices mean more break-fix tickets; raise ticket volume in the Staffing Calculator to see the cost in people." });
      }
      return out;
    },
    "m365-licenses": function (ctx) {
      var out = [], jml = read.jml(), plan = mainPlan(ctx.rows);
      if (jml && !jml.reqs.length) out.push(empty("jml-tracker", "requests"));
      else if (jml) {
        var lv = leaversWithLicenses(jml), price = plan ? plan.price : 0;
        if (lv.length) out.push({ to: "jml-tracker", text: L.num(lv.length) + (lv.length === 1 ? " leaver has" : " leavers have") + " a license task still open in " + src("jml-tracker") + " (" + lv.slice(0, 3).map(function (r) { return r.name; }).join(", ") + (lv.length > 3 ? " and more" : "") + "). " + (price ? "At " + L.money(price) + " a month each, that is " + L.money(lv.length * price * 12) + " a year until they are removed." : "") });
        else out.push({ to: "jml-tracker", text: "Every past leaver in " + src("jml-tracker") + " has had licenses removed." });
        var j = upcoming(jml, "Joiner", 90);
        if (plan && j.length) {
          var spare = Math.max(0, plan.purchased - plan.assigned);
          out.push({ to: "jml-tracker", text: j.length + (j.length === 1 ? " new hire starts" : " new hires start") + " in the next 90 days. " + plan.sku + " has " + L.num(spare) + " spare " + (spare === 1 ? "seat" : "seats") + (spare >= j.length ? ", enough to cover them, so keep that many back when you trim." : ", so buy " + (j.length - spare) + " more before they start.") });
        }
      }
      var ai = read.ai();
      if (ai && !ai.rows.length) out.push(empty("ai-register", "tools"));
      else if (ai) {
        var paid = ai.rows.filter(function (r) { return r.seats > 0; });
        var cost = paid.reduce(function (a, r) { return a + r.seats * r.price * 12; }, 0);
        var cop = ctx.rows.filter(function (r) { return /copilot/i.test(r.sku); })[0];
        out.push({ to: "ai-register", text: src("ai-register").charAt(0).toUpperCase() + src("ai-register").slice(1) + " tracks " + paid.length + " paid AI tools at " + L.money(cost) + " a year." + (cop ? " " + cop.sku + " here shows " + L.num(cop.active) + " of " + L.num(cop.assigned) + " assigned seats in use; keep both lists in step." : "") });
      }
      return out;
    },
    "downtime-cost": function (ctx) {
      var out = [], m = read.m365(), ai = read.ai();
      if (m && !m.rows.length) out.push(empty("m365-licenses", "licenses"));
      else if (m) {
        var users = basePlans(m.rows).reduce(function (a, r) { return a + r.assigned; }, 0);
        var mail = ctx.rows.filter(function (r) { return /email|teams|365|exchange/i.test(r.name); })[0];
        if (users) out.push({ to: "m365-licenses", text: src("m365-licenses").charAt(0).toUpperCase() + src("m365-licenses").slice(1) + " shows " + L.num(users) + " people with a Microsoft 365 plan." + (mail ? " " + mail.name + " here lists " + L.num(mail.users) + " users" + (Math.abs(mail.users - users) > users * 0.1 ? "; update it so the outage cost is right." : ", which matches.") : " Add email and Teams as a system; everyone stops when it is down.") });
      }
      if (ai && !ai.rows.length) out.push(empty("ai-register", "tools"));
      else if (ai) {
        var names = ctx.rows.map(function (r) { return r.name.toLowerCase(); });
        var key = ai.rows.filter(function (r) { return (r.status === "Approved" || r.status === "Approved with limits") && r.active >= 50 && !names.some(function (n) { return n.indexOf(r.name.toLowerCase()) >= 0; }); });
        out.push({ to: "ai-register", text: key.length
          ? key.length + " approved AI " + (key.length === 1 ? "tool has" : "tools have") + " 50 or more daily users in " + src("ai-register") + " (" + key.map(function (r) { return r.name; }).join("; ") + "). If work stops when " + (key.length === 1 ? "it is" : "they are") + " down, add " + (key.length === 1 ? "it" : "them") + " here as a system."
          : "No widely used AI tool in " + src("ai-register") + " is missing from this list." });
      }
      return out;
    },
    "desk-staffing": function () {
      var out = [], jml = read.jml(), dev = read.device();
      if (jml && !jml.reqs.length) out.push(empty("jml-tracker", "requests"));
      else if (jml) {
        var s = jml.J.summarize(jml.reqs, Date.now(), jml.tpls);
        var months = s.trend.filter(function (m) { return m.requests > 0; });
        var perMonth = months.length ? months.reduce(function (a, m) { return a + m.requests; }, 0) / months.length : 0;
        var itTasks = {};
        jml.J.TYPES.forEach(function (t) { itTasks[t] = (jml.tpls[t] || []).filter(function (x) { return x.owner === "IT"; }).length; });
        var avgTasks = (itTasks.Joiner + itTasks.Mover + itTasks.Leaver) / 3;
        var hoursWeek = perMonth * avgTasks * 20 / 60 / 4.33;
        out.push({ to: "jml-tracker", text: "Onboarding and offboarding run about " + L.num(perMonth, 1) + " requests a month in " + src("jml-tracker") + ", roughly " + L.num(hoursWeek, 1) + " hours a week of IT tasks at 20 minutes each. Count them in ticket volume, or as shrinkage if another team does them." });
      }
      if (dev && !dev.fleet.some(function (r) { return r.count > 0; })) out.push(empty("device-refresh", "devices"));
      else if (dev) {
        var p = dev.D.plan(dev.fleet, dev.settings), f = p.years[0];
        out.push({ to: "device-refresh", text: L.pct(f.inService ? f.outOfWarranty / f.inService : 0) + " of devices run past warranty in " + f.year + " in " + src("device-refresh") + ". Out-of-warranty fleets usually raise hardware tickets; " + (f.outOfWarranty / Math.max(1, f.inService) > 0.2 ? "allow extra ticket volume, or bring the refresh forward." : "that share is manageable.") });
      }
      return out;
    },
    "jml-tracker": function () {
      var out = [], m = read.m365(), dev = read.device();
      var plan = m ? mainPlan(m.rows) : null, laptop = dev ? avgLaptop(dev.fleet) : 0;
      if (m && !m.rows.length) out.push(empty("m365-licenses", "licenses"));
      if (dev && !dev.fleet.some(function (r) { return r.count > 0; })) out.push(empty("device-refresh", "devices"));
      if (plan || laptop) {
        out.push({ to: plan ? "m365-licenses" : "device-refresh", text: "Each new hire costs about " + (laptop ? L.money(laptop) + " for a laptop (" + src("device-refresh") + ")" : "") + (laptop && plan ? " plus " : "") +
          (plan ? L.money(plan.price) + " a month for " + plan.sku + " (" + src("m365-licenses") + ")" : "") + ", ready before day one. Late leavers cost the same license every month until it is removed." });
      }
      if (m) {
        var cop = m.rows.filter(function (r) { return /copilot/i.test(r.sku); })[0];
        if (cop && cop.assigned) out.push({ to: "m365-licenses", text: "Only " + L.pct(cop.active / cop.assigned) + " of " + cop.sku + " seats are in use. Add a \u201cdoes this person need Copilot?\u201d step to the joiner and mover checklists instead of giving it to everyone." });
      }
      return out;
    },
    "ai-register": function (ctx) {
      var out = [], m = read.m365(), t = read.downtime();
      if (m && !m.rows.length) out.push(empty("m365-licenses", "licenses"));
      else if (m) {
        var cop = m.rows.filter(function (r) { return /copilot/i.test(r.sku); })[0];
        var reg = ctx.rows.filter(function (r) { return /copilot/i.test(r.name); })[0];
        if (cop) out.push({ to: "m365-licenses", text: src("m365-licenses").charAt(0).toUpperCase() + src("m365-licenses").slice(1) + " shows " + L.num(cop.purchased) + " " + cop.sku + " seats with " + L.num(cop.active) + " active." + (reg ? (reg.seats === cop.purchased && reg.active === cop.active ? " That matches " + reg.name + " here." : " " + reg.name + " here says " + reg.seats + " seats and " + reg.active + " active; update one of them.") : " Add it to the register.") });
      }
      if (t) {
        var heavy = ctx.rows.filter(function (r) { return (r.status === "Approved" || r.status === "Approved with limits") && r.active >= 50; });
        if (heavy.length) out.push({ to: "downtime-cost", text: heavy.length + " approved " + (heavy.length === 1 ? "tool is" : "tools are") + " used by 50 or more people (" + heavy.map(function (r) { return r.name; }).join("; ") + "). Price an outage of " + (heavy.length === 1 ? "it" : "them") + " in the Downtime planner" + (t.rows.length ? ", where " + src("downtime-cost") + " lists " + t.rows.length + " systems." : "; your planner has no systems yet.") });
      }
      return out;
    }
  };

  /* Renders the "Connected tools" card. ctx carries this page's own numbers. */
  function render(el, tool, ctx) {
    if (!el) return;
    var items = [];
    try { items = (BUILDERS[tool] || function () { return []; })(ctx || {}); } catch (e) { items = []; }
    var others = Object.keys(C.TOOLS).filter(function (k) { return k !== tool; });
    el.innerHTML = "<h3>Connected tools</h3>" +
      '<p class="lead">These read what the other tools hold in this browser, or their demo data, so the six tools tell one story about ' + L.esc(C.COMPANY.name) + " or your own shop.</p>" +
      (items.length ? '<ul class="links">' + items.map(function (it) {
        return "<li><p>" + L.esc(it.text) + '</p><a href="/' + it.to + '/">Open the ' + L.esc(C.TOOLS[it.to].title) + " \u2192</a></li>";
      }).join("") + "</ul>" : "") +
      '<p class="hint">All six tools: ' + others.map(function (k) { return '<a href="/' + k + '/">' + L.esc(C.TOOLS[k].title) + "</a>"; }).join(" · ") + "</p>";
  }

  root.LabLinks = { render: render };
})(typeof window !== "undefined" ? window : globalThis);
