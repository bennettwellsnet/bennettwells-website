/*
 * Joiner / Mover / Leaver Tracker: the rules.
 * Pure functions, no DOM. Exposed as window.JML (and module.exports for tests).
 *
 * Each request gets a checklist from its template. Every task has an owner and
 * a due time measured in hours from the effective date (negative means before).
 * Access-removal tasks are marked critical: a late one is an audit finding.
 */
(function (root) {
  "use strict";

  var H = 3600 * 1000;

  var TEMPLATES = {
    Joiner: [
      { id: "j-hr", task: "HR submits new-hire details", owner: "HR", offset: -120 },
      { id: "j-mgr", task: "Manager confirms the app access list", owner: "Manager", offset: -72 },
      { id: "j-acct", task: "Create Entra ID account", owner: "IT", offset: -48 },
      { id: "j-lic", task: "Assign Microsoft 365 license", owner: "IT", offset: -48 },
      { id: "j-grp", task: "Add to department groups and apps", owner: "IT", offset: -24 },
      { id: "j-dev", task: "Ship a laptop enrolled in Intune or Jamf", owner: "IT", offset: -24 },
      { id: "j-mfa", task: "First-day sign-in and MFA setup", owner: "IT", offset: 4 }
    ],
    Mover: [
      { id: "m-req", task: "Manager submits the role change", owner: "Manager", offset: -72 },
      { id: "m-add", task: "Add new role groups and apps", owner: "IT", offset: 0 },
      { id: "m-rem", task: "Remove access from the old role", owner: "IT", offset: 24, critical: true },
      { id: "m-lic", task: "Adjust license if the role needs it", owner: "IT", offset: 24 },
      { id: "m-ok", task: "Manager confirms access is right", owner: "Manager", offset: 72 }
    ],
    Leaver: [
      { id: "l-hr", task: "HR submits the termination notice", owner: "HR", offset: -24 },
      { id: "l-dis", task: "Disable sign-in and revoke sessions", owner: "IT", offset: 1, critical: true },
      { id: "l-mfa", task: "Remove MFA methods and Entra devices", owner: "IT", offset: 4, critical: true },
      { id: "l-saas", task: "Remove access to apps outside SSO", owner: "IT", offset: 24, critical: true },
      { id: "l-mbx", task: "Convert mailbox to shared and set a delegate", owner: "IT", offset: 24 },
      { id: "l-od", task: "Transfer OneDrive files to the manager", owner: "IT", offset: 72 },
      { id: "l-lic", task: "Remove licenses and group memberships", owner: "IT", offset: 72 },
      { id: "l-dev", task: "Collect and wipe the laptop", owner: "IT", offset: 168 }
    ]
  };

  var TYPES = Object.keys(TEMPLATES);

  function find(type, id, tpls) {
    var list = (tpls || TEMPLATES)[type] || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function dueAt(req, t) { return new Date(req.effective).getTime() + t.offset * H; }

  /* One of: on-time, late, overdue, upcoming. */
  function status(req, t, now) {
    var done = req.done && req.done[t.id] ? new Date(req.done[t.id]).getTime() : null;
    var due = dueAt(req, t);
    if (done != null) return done <= due ? "on-time" : "late";
    return now > due ? "overdue" : "upcoming";
  }

  function review(req, now, tpls) {
    var tpl = (tpls || TEMPLATES)[req.type] || [];
    var tasks = tpl.map(function (t) {
      var st = status(req, t, now);
      var done = req.done && req.done[t.id] ? new Date(req.done[t.id]).getTime() : null;
      var due = dueAt(req, t);
      var lateBy = st === "late" ? (done - due) / H : st === "overdue" ? (now - due) / H : 0;
      return { def: t, status: st, due: due, done: done, lateBy: lateBy };
    });
    var count = function (s) { return tasks.filter(function (x) { return x.status === s; }).length; };
    var finished = tasks.length && tasks.every(function (x) { return x.done != null; });
    // Ready means every task due before the start time is done; first-day tasks are excluded.
    var prep = tasks.filter(function (x) { return x.def.offset <= 0; });
    var lastPrep = prep.length && prep.every(function (x) { return x.done != null; }) ? Math.max.apply(null, prep.map(function (x) { return x.done; })) : null;
    var eff = new Date(req.effective).getTime();
    var critical = tasks.filter(function (x) { return x.def.critical && (x.status === "late" || x.status === "overdue"); });
    var overall = count("overdue") ? "overdue" : finished ? (count("late") ? "closed-late" : "closed") : "open";
    return {
      req: req, tasks: tasks, onTime: count("on-time"), late: count("late"), overdue: count("overdue"), upcoming: count("upcoming"),
      finished: finished, overall: overall, critical: critical,
      // Joiners: hours after the start time until the last setup task closed (0 = ready on day one).
      readyHours: req.type === "Joiner" && lastPrep != null ? Math.max(0, (lastPrep - eff) / H) : null
    };
  }

  function summarize(reqs, now, tpls) {
    var reviews = reqs.map(function (r) { return review(r, now, tpls); });
    var byType = {};
    TYPES.forEach(function (t) { byType[t] = { onTime: 0, late: 0, overdue: 0, upcoming: 0, requests: 0 }; });
    var all = { onTime: 0, late: 0, overdue: 0, upcoming: 0 };
    reviews.forEach(function (rv) {
      var b = byType[rv.req.type];
      if (!b) return;
      b.requests++;
      ["onTime", "late", "overdue", "upcoming"].forEach(function (k) { b[k] += rv[k]; all[k] += rv[k]; });
    });
    var closedTasks = all.onTime + all.late;
    var joiners = reviews.filter(function (r) { return r.readyHours != null; });
    return {
      reviews: reviews,
      byType: byType,
      totals: all,
      onTimeRate: closedTasks ? all.onTime / closedTasks : 1,
      openRequests: reviews.filter(function (r) { return !r.finished; }).length,
      findings: reviews.reduce(function (a, r) { return a.concat(r.critical.map(function (c) { return { review: r, task: c }; })); }, []),
      trend: trend(reviews, now),
      readyOnDayOne: joiners.length ? joiners.filter(function (r) { return r.readyHours <= 0; }).length / joiners.length : null,
      avgReadyHours: joiners.length ? joiners.reduce(function (a, r) { return a + r.readyHours; }, 0) / joiners.length : null
    };
  }


  /* Last six months by effective date: on-time share of finished tasks and day-one readiness. */
  function trend(reviews, now) {
    var d = new Date(now), months = [];
    for (var i = 5; i >= 0; i--) {
      var m = new Date(d.getFullYear(), d.getMonth() - i, 1);
      months.push({ key: m.getFullYear() * 12 + m.getMonth(), label: m.toLocaleString("en-US", { month: "short" }), onTime: 0, done: 0, joiners: 0, ready: 0, requests: 0 });
    }
    reviews.forEach(function (rv) {
      var e = new Date(rv.req.effective), k = e.getFullYear() * 12 + e.getMonth();
      var b = months.filter(function (m) { return m.key === k; })[0];
      if (!b) return;
      b.requests++;
      b.onTime += rv.onTime; b.done += rv.onTime + rv.late;
      if (rv.readyHours != null) { b.joiners++; if (rv.readyHours <= 0) b.ready++; }
    });
    return months.map(function (m) {
      return { label: m.label, requests: m.requests, onTimeRate: m.done ? m.onTime / m.done : null, readyRate: m.joiners ? m.ready / m.joiners : null };
    });
  }

  /* Validate an edited set of checklists; falls back to the defaults for a missing type. */
  function cleanTemplates(t) {
    var out = {};
    TYPES.forEach(function (type) {
      var list = t && Array.isArray(t[type]) ? t[type] : TEMPLATES[type];
      out[type] = list.filter(function (x) { return x && x.task; }).slice(0, 40).map(function (x, i) {
        var off = Number(x.offset);
        return {
          id: /^[a-z0-9-]{1,24}$/i.test(x.id || "") ? x.id : type.charAt(0).toLowerCase() + "-c" + i + "-" + Math.random().toString(36).slice(2, 7),
          task: String(x.task).slice(0, 100),
          owner: ["HR", "Manager", "IT", "Facilities", "Security"].indexOf(x.owner) >= 0 ? x.owner : "IT",
          offset: isFinite(off) ? Math.max(-2000, Math.min(2000, Math.round(off))) : 0,
          critical: !!x.critical
        };
      });
    });
    return out;
  }

  /*
   * Demo workforce for Larkspur & Vale (about 1,000 people):
   * 15% yearly turnover = 150 leavers, fairly steady through the year.
   * 18% yearly hiring = 180 joiners, in waves: a January budget wave and a
   * June to August wave of new graduates, quiet in the fall.
   * About 8% move roles each year.
   * Index 0 = January.
   */
  var DEMO_PLAN = {
    people: 1000, turnover: 0.15, hiring: 0.18,
    hires: [22, 10, 12, 8, 10, 30, 28, 20, 16, 8, 6, 10],
    leavers: [16, 11, 12, 11, 12, 14, 13, 14, 12, 11, 10, 14],
    movers: [8, 6, 7, 6, 6, 7, 7, 6, 8, 7, 6, 6]
  };

  function rng(seed) {
    return function () {
      seed = (seed + 0x6D2B79F5) | 0;
      var t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  var FIRST = ["Avery", "Blake", "Casey", "Dana", "Elliot", "Fran", "Gabe", "Hana", "Ira", "Jada", "Kai", "Lena", "Milo", "Nia", "Owen", "Pia", "Quinn", "Rosa",
    "Sam", "Tess", "Uma", "Vic", "Wes", "Xena", "Yara", "Zane", "Ana", "Ben", "Cleo", "Dev", "Eva", "Finn", "Gia", "Hugo", "Iris", "Jon", "Kira", "Leo", "Maya", "Noah"];
  var LAST = ["Adler", "Brooks", "Chen", "Diaz", "Ellis", "Ford", "Garcia", "Hale", "Ito", "James", "Khan", "Lopez", "Moore", "Nguyen", "Ortiz", "Patel", "Quist",
    "Reyes", "Shaw", "Tran", "Usman", "Vance", "Walsh", "Young", "Zhou", "Baker", "Cole", "Dunn", "Evans", "Fox", "Grant", "Hayes", "Irwin", "Jordan", "Kim", "Lee", "Mills", "Nash", "Park", "Reed"];
  var DEPTS = [["Consulting", 55], ["Sales", 10], ["Finance", 8], ["Operations", 8], ["Marketing", 6], ["Engineering", 6], ["HR", 4], ["Legal", 3]];

  /* Demo requests from six months back to 90 days ahead, with tasks done, late or open. */
  function demo(now) {
    var R = rng(20270101), day = 24 * H, horizon = now + 90 * day;
    var pick = function (arr) { return arr[Math.floor(R() * arr.length)]; };
    var dept = function () {
      var x = R() * 100, acc = 0;
      for (var i = 0; i < DEPTS.length; i++) { acc += DEPTS[i][1]; if (x < acc) return DEPTS[i][0]; }
      return "Consulting";
    };
    var base = new Date(now), list = [], seq = 0, used = {};
    var name = function () {
      for (var k = 0; k < 20; k++) { var n = pick(FIRST) + " " + pick(LAST); if (!used[n]) { used[n] = 1; return n; } }
      return pick(FIRST) + " " + pick(LAST) + " " + (++seq);
    };
    for (var mo = -5; mo <= 3; mo++) {
      var first = new Date(base.getFullYear(), base.getMonth() + mo, 1);
      var m = first.getMonth(), daysIn = new Date(first.getFullYear(), m + 1, 0).getDate();
      var weekdays = [], mondays = [];
      for (var d = 1; d <= daysIn; d++) {
        var dt = new Date(first.getFullYear(), m, d), w = dt.getDay();
        if (w >= 1 && w <= 5) weekdays.push(d);
        if (w === 1) mondays.push(d);
      }
      var add = function (type, dayOfMonth, hour) {
        var e = new Date(first.getFullYear(), m, dayOfMonth, hour, 0, 0, 0).getTime();
        if (e > horizon) return;
        list.push({ type: type, effective: e });
      };
      // New hires start on Mondays, and half of each month's class starts together on the first Monday.
      for (var j = 0; j < DEMO_PLAN.hires[m]; j++) add("Joiner", R() < 0.5 ? mondays[0] : pick(mondays), 9);
      for (var l = 0; l < DEMO_PLAN.leavers[m]; l++) add("Leaver", R() < 0.45 ? weekdays[weekdays.length - 1] : pick(weekdays), 17);
      for (var v = 0; v < DEMO_PLAN.movers[m]; v++) add("Mover", pick(mondays), 9);
    }
    list.sort(function (a, b) { return a.effective - b.effective; });
    return list.map(function (r, i) {
      var done = {}, ageMonths = Math.max(0, (now - r.effective) / (30 * day));
      // The desk improved over the six months: older requests ran late more often.
      var pLate = 0.03 + 0.035 * Math.min(5, ageMonths);
      TEMPLATES[r.type].forEach(function (t) {
        var due = r.effective + t.offset * H;
        if (due > now) {
          if (due - now < 7 * day && R() < 0.55) done[t.id] = new Date(Math.min(now, due - (2 + R() * 20) * H)).toISOString();
          return;
        }
        var recent = now - due < 10 * day;
        if (recent && R() < 0.1) return; // still open: overdue
        var late = R() < (t.critical ? pLate * 0.6 : pLate);
        var when = late ? due + (1 + R() * (t.critical ? 20 : 60)) * H : due - (1 + R() * 20) * H;
        done[t.id] = new Date(Math.min(now, when)).toISOString();
      });
      return { id: "demo-" + (i + 1), name: name(), dept: dept(), type: r.type, effective: new Date(r.effective).toISOString(), done: done };
    });
  }

  /* Requests by month and type: six months back to three ahead. */
  function volume(reqs, now) {
    var d = new Date(now), months = [];
    for (var i = -5; i <= 3; i++) {
      var m = new Date(d.getFullYear(), d.getMonth() + i, 1);
      months.push({ key: m.getFullYear() * 12 + m.getMonth(), label: m.toLocaleString("en-US", { month: "short" }), future: i > 0, Joiner: 0, Mover: 0, Leaver: 0 });
    }
    reqs.forEach(function (r) {
      var e = new Date(r.effective), k = e.getFullYear() * 12 + e.getMonth();
      var b = months.filter(function (x) { return x.key === k; })[0];
      if (b && b[r.type] != null) b[r.type]++;
    });
    return months;
  }

  var DEMO_VERSION = 2; // bump when the demo changes so saved copies of an older demo are replaced

  var api = { DEMO_VERSION: DEMO_VERSION, DEMO_PLAN: DEMO_PLAN, volume: volume, trend: trend, cleanTemplates: cleanTemplates, TEMPLATES: TEMPLATES, TYPES: TYPES, find: find, dueAt: dueAt, status: status, review: review, summarize: summarize, demo: demo };
  root.JML = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
