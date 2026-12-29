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

  function find(type, id) {
    var list = TEMPLATES[type] || [];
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

  function review(req, now) {
    var tpl = TEMPLATES[req.type] || [];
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

  function summarize(reqs, now) {
    var reviews = reqs.map(function (r) { return review(r, now); });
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
      readyOnDayOne: joiners.length ? joiners.filter(function (r) { return r.readyHours <= 0; }).length / joiners.length : null,
      avgReadyHours: joiners.length ? joiners.reduce(function (a, r) { return a + r.readyHours; }, 0) / joiners.length : null
    };
  }

  /* Demo requests placed around "now" so the board always has a mix of states. */
  function demo(now) {
    var day = 24 * H;
    var at = function (daysFromNow, hour) {
      var d = new Date(now + daysFromNow * day);
      d.setHours(hour, 0, 0, 0);
      return d.toISOString();
    };
    var doneAll = function (type, effIso, lateIds, skipIds) {
      var out = {};
      (TEMPLATES[type]).forEach(function (t) {
        if (skipIds && skipIds.indexOf(t.id) >= 0) return;
        var due = new Date(effIso).getTime() + t.offset * H;
        var when = lateIds && lateIds[t.id] != null ? due + lateIds[t.id] * H : due - 2 * H;
        if (when <= now) out[t.id] = new Date(when).toISOString();
      });
      return out;
    };
    var list = [
      { name: "Jordan Reyes", dept: "Finance", type: "Joiner", effective: at(-21, 9) },
      { name: "Priya Nair", dept: "Consulting", type: "Joiner", effective: at(-10, 9), lateIds: { "j-dev": 30, "j-mfa": 2 } },
      { name: "Sam Okafor", dept: "Marketing", type: "Joiner", effective: at(3, 9), skip: ["j-acct", "j-lic", "j-grp", "j-dev"] },
      { name: "Elena Brooks", dept: "Sales", type: "Joiner", effective: at(8, 9) },
      { name: "Marcus Lee", dept: "Consulting", type: "Mover", effective: at(-14, 9), lateIds: { "m-rem": 96 } },
      { name: "Hannah Cole", dept: "HR", type: "Mover", effective: at(-2, 9), skip: ["m-rem", "m-lic", "m-ok"] },
      { name: "David Kim", dept: "Engineering", type: "Leaver", effective: at(-18, 17) },
      { name: "Rachel Stone", dept: "Sales", type: "Leaver", effective: at(-9, 17), lateIds: { "l-dis": 15, "l-saas": 50 } },
      { name: "Tom Alvarez", dept: "Operations", type: "Leaver", effective: at(-3, 17), skip: ["l-saas", "l-od", "l-lic", "l-dev"] },
      { name: "Grace Wu", dept: "Legal", type: "Leaver", effective: at(4, 17) }
    ];
    return list.map(function (r, i) {
      return { id: "demo-" + (i + 1), name: r.name, dept: r.dept, type: r.type, effective: r.effective, done: doneAll(r.type, r.effective, r.lateIds, r.skip) };
    });
  }

  var api = { TEMPLATES: TEMPLATES, TYPES: TYPES, find: find, dueAt: dueAt, status: status, review: review, summarize: summarize, demo: demo };
  root.JML = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
