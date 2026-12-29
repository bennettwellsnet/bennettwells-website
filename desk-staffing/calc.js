/*
 * Service Desk Staffing Calculator: the math.
 * Pure functions, no DOM. Exposed as window.DeskStaffing (and module.exports for tests).
 *
 * Live channels (phone, chat) are sized with Erlang C for the busiest hour and
 * an average hour. Tickets and email are sized by workload. Shrinkage turns
 * people on the floor into the FTEs you must employ.
 */
(function (root) {
  "use strict";

  var DEMO = {
    days: 5, hours: 10, open: 8, peakShare: 16, shrinkage: 30, fteHours: 40, current: 4, salary: 85000, deflect: 0, profile: "morning", custom: [],
    phone: { volume: 150, aht: 9, slPct: 80, slSec: 60 },
    chat: { volume: 200, aht: 12, slPct: 80, slSec: 120, concurrency: 2 },
    tickets: { volume: 300, aht: 12 }
  };

  // Erlang C probability that a contact waits, for N agents and A erlangs of traffic.
  function erlangC(N, A) {
    if (A <= 0) return 0;
    if (N <= A) return 1;
    var inv = 1; // running 1/ErlangB, computed with the stable recursion
    for (var k = 1; k <= N; k++) inv = 1 + (k / A) * inv;
    var B = 1 / inv;
    return B / (1 - (A / N) * (1 - B));
  }

  // Share of contacts answered within t seconds.
  function serviceLevel(N, A, ahtSec, tSec) {
    if (A <= 0) return 1;
    if (N <= A) return 0;
    return 1 - erlangC(N, A) * Math.exp(-(N - A) * (tSec / ahtSec));
  }

  // Smallest number of agents that meets the target, with occupancy capped at maxOcc.
  function agentsFor(A, ahtSec, tSec, target, maxOcc) {
    if (A <= 0) return 0;
    maxOcc = maxOcc || 0.85;
    var N = Math.max(1, Math.ceil(A));
    while (N < 10000) {
      if (serviceLevel(N, A, ahtSec, tSec) >= target && A / N <= maxOcc) return N;
      N++;
    }
    return N;
  }

  function n(v, lo, hi, d) { v = Number(v); if (!isFinite(v)) v = d; return Math.min(hi, Math.max(lo, v)); }

  function clean(s) {
    s = s || {};
    var p = s.phone || {}, c = s.chat || {}, t = s.tickets || {};
    return {
      days: n(s.days, 1, 7, 5), hours: n(s.hours, 1, 24, 10), peakShare: n(s.peakShare, 1, 100, 15),
      shrinkage: n(s.shrinkage, 0, 80, 30), fteHours: n(s.fteHours, 1, 80, 40), current: n(s.current, 0, 10000, 0),
      salary: n(s.salary, 0, 1e7, 0),
      open: Math.round(n(s.open, 0, 23, 8)),
      deflect: n(s.deflect, 0, 90, 0),
      profile: ["morning", "flat", "custom"].indexOf(s.profile) >= 0 ? s.profile : "morning",
      custom: Array.isArray(s.custom) ? s.custom.map(function (v) { return n(v, 0, 100, 0); }).slice(0, 24) : [],
      phone: { volume: n(p.volume, 0, 1e6, 0), aht: n(p.aht, 0.5, 600, 8), slPct: n(p.slPct, 1, 99.9, 80), slSec: n(p.slSec, 1, 3600, 60) },
      chat: { volume: n(c.volume, 0, 1e6, 0), aht: n(c.aht, 0.5, 600, 10), slPct: n(c.slPct, 1, 99.9, 80), slSec: n(c.slSec, 1, 3600, 120), concurrency: n(c.concurrency, 1, 6, 2) },
      tickets: { volume: n(t.volume, 0, 1e6, 0), aht: n(t.aht, 0.5, 1200, 15) }
    };
  }

  /*
   * Phone and chat share one blended pool of agents. Traffic is added in erlangs
   * (chat handle time divided by concurrency) and sized to the stricter of the two
   * targets. Tickets fill the time between live contacts.
   */
  function livePool(s, phonePerHour, chatPerHour) {
    var pAht = s.phone.aht * 60, cAht = s.chat.aht * 60 / s.chat.concurrency;
    var Ap = phonePerHour * pAht / 3600, Ac = chatPerHour * cAht / 3600, A = Ap + Ac;
    var aht = A > 0 ? (Ap * pAht + Ac * cAht) / A : pAht;
    var hasP = s.phone.volume > 0, hasC = s.chat.volume > 0;
    var tSec = hasP && hasC ? Math.min(s.phone.slSec, s.chat.slSec) : hasP ? s.phone.slSec : s.chat.slSec;
    var target = (hasP && hasC ? Math.max(s.phone.slPct, s.chat.slPct) : hasP ? s.phone.slPct : s.chat.slPct) / 100;
    var N = agentsFor(A, aht, tSec, target);
    return {
      erlangs: A, agents: N, ahtSec: aht, tSec: tSec, target: target,
      sl: N ? serviceLevel(N, A, aht, tSec) : 1, occupancy: N ? A / N : 0
    };
  }

  // Share of a day's contacts in each open hour. Morning peak follows a typical internal IT desk.
  var MORNING = { 6: 2, 7: 5, 8: 12, 9: 15, 10: 13, 11: 11, 12: 8, 13: 9, 14: 10, 15: 9, 16: 8, 17: 5, 18: 3, 19: 2 };
  function profile(s) {
    var w = [];
    for (var h = 0; h < s.hours; h++) {
      var hr = (s.open + h) % 24;
      w.push(s.profile === "flat" ? 1 : s.profile === "custom" ? (s.custom[h] != null ? s.custom[h] : 0) : (MORNING[hr] || 1.5));
    }
    var sum = w.reduce(function (a, b) { return a + b; }, 0);
    if (sum <= 0) { w = w.map(function () { return 1; }); sum = w.length; }
    return w.map(function (v) { return v / sum; });
  }

  function deflected(s) {
    var f = 1 - s.deflect / 100;
    var o = JSON.parse(JSON.stringify(s));
    o.phone.volume *= f; o.chat.volume *= f; o.tickets.volume *= f;
    return o;
  }

  function plan(s0) {
    var s = deflected(clean(s0));
    s.peakShare = Math.max.apply(null, profile(s)) * 100;
    var weekHours = s.days * s.hours;
    var peakOf = function (v) { return (v / s.days) * s.peakShare / 100; };
    var avgOf = function (v) { return v / weekHours; };

    var peak = livePool(s, peakOf(s.phone.volume), peakOf(s.chat.volume));
    var avg = livePool(s, avgOf(s.phone.volume), avgOf(s.chat.volume));

    var ticketHours = s.tickets.volume * s.tickets.aht / 60;
    var liveHours = (s.phone.volume * s.phone.aht + s.chat.volume * s.chat.aht / s.chat.concurrency) / 60;
    var At = weekHours ? ticketHours / weekHours : 0;
    var OCC = 0.85;

    // People needed on shift: enough to meet the live target, and enough to work all traffic at 85% occupancy.
    var floorAvg = Math.max(avg.agents, (avg.erlangs + At) / OCC);
    var floorPeak = Math.max(peak.agents, Math.ceil((peak.erlangs + At) / OCC - 1e-9));
    var productive = s.fteHours * (1 - s.shrinkage / 100);
    var fteWork = productive > 0 ? floorAvg * weekHours / productive : 0;
    var fteNeeded = Math.max(fteWork, floorPeak);
    var fte = Math.round(fteNeeded * 10) / 10;
    var hire = Math.ceil(fteNeeded - 0.05);
    var contacts = s.phone.volume + s.chat.volume + s.tickets.volume;
    var cost = hire * s.salary;

    return {
      s: s, weekHours: weekHours, peak: peak, avg: avg,
      ticketHours: ticketHours, liveHours: liveHours, workHours: ticketHours + liveHours,
      floorAvg: floorAvg, floorPeak: floorPeak,
      fte: fte, fteHire: hire, gap: hire - s.current,
      contacts: contacts, costPerContact: contacts ? cost / (contacts * 52) : 0, cost: cost,
      peakDriven: floorPeak > fteWork,
      perAgentWeek: hire ? contacts / hire : 0
    };
  }

  /* Live service level at the peak hour across a range of agent counts. */
  function curve(s0) {
    var p = plan(s0), ch = p.peak;
    if (ch.erlangs <= 0) return [];
    var lo = Math.max(1, ch.agents - 2), hi = ch.agents + 4, out = [];
    for (var N = lo; N <= hi; N++) out.push({ agents: N, sl: serviceLevel(N, ch.erlangs, ch.ahtSec, ch.tSec) });
    return out;
  }


  /* Techs needed in each open hour of an average day, and an 8-hour-style shift plan that covers it. */
  function hourly(s0) {
    var s = deflected(clean(s0));
    var w = profile(s), weekHours = s.days * s.hours;
    var At = weekHours ? (s.tickets.volume * s.tickets.aht / 60) / weekHours : 0;
    var need = w.map(function (share, h) {
      var pool = livePool(s, (s.phone.volume / s.days) * share, (s.chat.volume / s.days) * share);
      return { hour: (s.open + h) % 24, share: share, live: pool.agents, need: Math.max(pool.agents, Math.ceil((pool.erlangs + At) / 0.85 - 1e-9)) };
    });
    // Greedy shift plan: shift length = FTE hours per day, capped by opening hours.
    var len = Math.max(1, Math.min(s.hours, Math.round(s.fteHours / Math.min(5, s.days))));
    var cover = need.map(function () { return 0; }), starts = {};
    for (var h = 0; h < need.length; h++) {
      while (cover[h] < need[h].need) {
        var st = Math.min(h, s.hours - len);
        starts[st] = (starts[st] || 0) + 1;
        for (var k = st; k < st + len; k++) cover[k]++;
      }
    }
    var shifts = Object.keys(starts).map(Number).sort(function (a, b) { return a - b; }).map(function (st) {
      return { start: (s.open + st) % 24, end: (s.open + st + len) % 24, people: starts[st] };
    });
    var perDay = shifts.reduce(function (a, x) { return a + x.people; }, 0);
    var daysPerFte = Math.min(5, s.days);
    var fteForShifts = perDay * (s.days / daysPerFte) / (1 - s.shrinkage / 100);
    return { need: need, cover: cover, shifts: shifts, shiftLength: len, perDay: perDay, fteForShifts: Math.round(fteForShifts * 10) / 10 };
  }

  var api = { hourly: hourly, profile: profile, DEMO: DEMO, erlangC: erlangC, serviceLevel: serviceLevel, agentsFor: agentsFor, clean: clean, plan: plan, curve: curve };
  root.DeskStaffing = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
