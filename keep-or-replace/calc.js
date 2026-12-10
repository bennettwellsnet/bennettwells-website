/*
 * Keep or Replace: the math.
 * Pure functions, no DOM. Exposed as window.KeepOrReplace (and module.exports for tests).
 */
(function (root) {
  "use strict";

  // Usable cubic feet assumes 8 ft walls packed about 75% full.
  var UNITS = [
    { id: "5x5", label: "5×5", capacity: 150, rent: 70 },
    { id: "5x10", label: "5×10", capacity: 300, rent: 100 },
    { id: "10x10", label: "10×10", capacity: 600, rent: 165 },
    { id: "10x15", label: "10×15", capacity: 900, rent: 220 },
    { id: "10x20", label: "10×20", capacity: 1200, rent: 280 },
    { id: "10x30", label: "10×30", capacity: 1800, rent: 380 }
  ];

  // Cube-sheet sizes, in cubic feet, for the add-an-item list.
  var PRESETS = [
    { name: "Sofa, 3 seat", cuft: 50, replace: 1200, resale: 250 },
    { name: "Loveseat", cuft: 35, replace: 800, resale: 150 },
    { name: "Armchair or recliner", cuft: 20, replace: 500, resale: 80 },
    { name: "Queen bed and mattress", cuft: 65, replace: 1100, resale: 150 },
    { name: "King bed and mattress", cuft: 75, replace: 1500, resale: 200 },
    { name: "Twin bed and mattress", cuft: 40, replace: 450, resale: 60 },
    { name: "Dresser", cuft: 40, replace: 600, resale: 120 },
    { name: "Nightstand", cuft: 5, replace: 120, resale: 25 },
    { name: "Dining table and 4 chairs", cuft: 50, replace: 800, resale: 150 },
    { name: "Coffee table", cuft: 10, replace: 200, resale: 40 },
    { name: "TV, 55 inch", cuft: 10, replace: 450, resale: 150 },
    { name: "TV stand", cuft: 15, replace: 200, resale: 30 },
    { name: "Bookcase", cuft: 20, replace: 150, resale: 25 },
    { name: "Desk", cuft: 25, replace: 300, resale: 60 },
    { name: "Office chair", cuft: 10, replace: 250, resale: 50 },
    { name: "Refrigerator", cuft: 45, replace: 1400, resale: 300 },
    { name: "Washer and dryer", cuft: 50, replace: 1400, resale: 350 },
    { name: "Grill", cuft: 15, replace: 400, resale: 80 },
    { name: "Bicycle", cuft: 10, replace: 600, resale: 200 },
    { name: "Tools and garage", cuft: 30, replace: 800, resale: 200 },
    { name: "Boxes, 10 medium", cuft: 30, replace: 400, resale: 0 },
    { name: "Keepsakes, 4 boxes", cuft: 12, replace: 0, resale: 0, mustKeep: true }
  ];

  var DEFAULT_ITEMS = [
    { name: "Sofa, 3 seat", cuft: 50, replace: 1200, resale: 250 },
    { name: "Queen bed and mattress", cuft: 65, replace: 1100, resale: 150 },
    { name: "Dresser", cuft: 40, replace: 600, resale: 120 },
    { name: "Dining table and 4 chairs", cuft: 50, replace: 800, resale: 150 },
    { name: "TV, 55 inch", cuft: 10, replace: 450, resale: 150 },
    { name: "Desk", cuft: 25, replace: 300, resale: 60 },
    { name: "Bookcases, 2", cuft: 40, replace: 300, resale: 50 },
    { name: "Washer and dryer", cuft: 50, replace: 1400, resale: 350 },
    { name: "Kitchen, 10 boxes", cuft: 30, replace: 900, resale: 50 },
    { name: "Clothes, 8 boxes", cuft: 24, replace: 2000, resale: 0, mustKeep: true },
    { name: "Photos and keepsakes", cuft: 12, replace: 0, resale: 0, mustKeep: true }
  ];

  var DEFAULTS = {
    months: 12,
    rentRaise: 8,        // % per year, applied after each full year
    insurance: 12,       // $ per month
    adminFee: 40,        // one time: admin fee and lock
    moveIn: 350,         // one time: truck and help to load the unit
    miles: 1000,         // storage to the new home
    tripCost: 400,       // your own travel to meet the load
    freightBase: 1.0,    // $ per cubic foot, any distance
    freightPerK: 2.0,    // $ per cubic foot per 1,000 miles
    moveQuote: 0,        // optional: a real quote for moving everything on the list
    carCuft: 60,         // what rides with you for free
    skipUnit: true,      // no unit if every kept item fits in the car
    sellKeep: 80,        // % of the resale price you actually pocket
    buyPct: 100,         // replacements at this % of new price (used = lower)
    priceGrowth: 3,      // % per year that replacement prices rise
    resaleSpread: 40     // test resale prices this % lower and higher
  };

  function num(value, fallback) {
    var n = Number(value);
    return isFinite(n) ? n : fallback;
  }

  function clampMin(n, min) { return n < min ? min : n; }

  function pickUnit(cuft, units) {
    units = units || UNITS;
    if (cuft <= 0) return null;
    for (var i = 0; i < units.length; i++) {
      if (cuft <= units[i].capacity) return units[i];
    }
    return units[units.length - 1];
  }

  // How many of the largest unit you need when even it is too small.
  function unitCount(cuft, unit) {
    if (!unit || cuft <= 0) return 0;
    return Math.max(1, Math.ceil(cuft / unit.capacity));
  }

  // Rent over the stay, billed by the month, with a raise after each full year.
  function rentTotal(monthly, months, raisePct) {
    var total = 0;
    var rate = monthly;
    var n = Math.ceil(months);
    for (var m = 0; m < n; m++) {
      if (m > 0 && m % 12 === 0) rate = rate * (1 + raisePct / 100);
      total += rate;
    }
    return total;
  }

  function freightPerCuft(s) {
    return clampMin(num(s.freightBase, 0), 0) + clampMin(num(s.freightPerK, 0), 0) * clampMin(num(s.miles, 0), 0) / 1000;
  }

  function totalCuft(items) {
    var t = 0;
    for (var i = 0; i < items.length; i++) t += clampMin(num(items[i].cuft, 0), 0);
    return t;
  }

  // Net cost to let an item go now and buy it again at the new place.
  function replaceNet(item, s) {
    var years = clampMin(num(s.months, 0), 0) / 12;
    var buy = clampMin(num(item.replace, 0), 0) * (num(s.buyPct, 100) / 100) * Math.pow(1 + num(s.priceGrowth, 0) / 100, years);
    var sell = clampMin(num(item.resale, 0), 0) * (num(s.sellKeep, 100) / 100);
    return { buy: buy, sell: sell, net: buy - sell };
  }

  // The cost of storing and moving a set of kept items.
  function keepCost(kept, s, units) {
    var cuft = totalCuft(kept);
    var allCuft = totalCuft(s.allItems || kept);
    var months = clampMin(num(s.months, 0), 0);
    var car = clampMin(num(s.carCuft, 0), 0);
    var out = {
      cuft: cuft, unit: null, unitCount: 0, rent: 0, insurance: 0, fees: 0,
      moveIn: 0, moveOut: 0, trip: 0, total: 0, fitsInCar: false, noUnit: false
    };
    if (cuft <= 0) return out;

    out.fitsInCar = cuft <= car;
    out.noUnit = out.fitsInCar && s.skipUnit !== false;

    if (!out.noUnit && months > 0) {
      out.unit = pickUnit(cuft, units);
      out.unitCount = unitCount(cuft, out.unit);
      out.rent = rentTotal(out.unit.rent * out.unitCount, months, num(s.rentRaise, 0));
      out.insurance = clampMin(num(s.insurance, 0), 0) * months;
      out.fees = clampMin(num(s.adminFee, 0), 0) * out.unitCount;
      out.moveIn = clampMin(num(s.moveIn, 0), 0);
    }

    // Freight only for what does not ride in the car.
    var freightCuft = out.fitsInCar ? 0 : cuft;
    var quote = clampMin(num(s.moveQuote, 0), 0);
    if (freightCuft > 0) {
      if (quote > 0 && allCuft > 0) out.moveOut = quote * (freightCuft / allCuft);
      else out.moveOut = freightCuft * freightPerCuft(s);
      out.trip = clampMin(num(s.tripCost, 0), 0);
    }

    out.total = out.rent + out.insurance + out.fees + out.moveIn + out.moveOut + out.trip;
    return out;
  }

  function sumReplace(items, s) {
    var buy = 0, sell = 0;
    for (var i = 0; i < items.length; i++) {
      var r = replaceNet(items[i], s);
      buy += r.buy;
      sell += r.sell;
    }
    return { buy: buy, sell: sell, net: buy - sell };
  }

  function plan(id, kept, let_go, s, units) {
    var k = keepCost(kept, s, units);
    var r = sumReplace(let_go, s);
    return {
      id: id,
      kept: kept,
      letGo: let_go,
      keep: k,
      replace: r,
      total: k.total + r.net
    };
  }

  // Per-item marginal cost of keeping it, at the per-cubic-foot rate of a given kept set.
  function itemKeepRate(k, s) {
    if (k.cuft <= 0) return { perCuftMonth: 0, perCuftOnce: 0 };
    var months = clampMin(num(s.months, 0), 0);
    var monthly = months > 0 ? (k.rent + k.insurance) / months / k.cuft : 0;
    var once = (k.fees + k.moveIn + k.moveOut + k.trip) / k.cuft;
    return { perCuftMonth: monthly, perCuftOnce: once };
  }

  // Find the cheapest set to keep. Must-keep items always stay.
  // Local search (flip one item at a time) from three starting points:
  // the per-item rule, keep everything, and keep only the must-keeps.
  function smartPlan(items, s, units) {
    function build(flags) {
      var kept = [], go = [];
      for (var j = 0; j < items.length; j++) (flags[j] ? kept : go).push(items[j]);
      return { flags: flags, plan: plan("smart", kept, go, s, units) };
    }

    function search(flags) {
      var best = build(flags);
      for (var pass = 0; pass < 6; pass++) {
        var improved = false;
        for (var k = 0; k < items.length; k++) {
          if (items[k].mustKeep) continue;
          var trial = best.flags.slice();
          trial[k] = !trial[k];
          var t = build(trial);
          if (t.plan.total < best.plan.total - 0.005) { best = t; improved = true; }
        }
        if (!improved) break;
      }
      return best;
    }

    var all = keepCost(items, s, units);
    var rate = itemKeepRate(all, s);
    var months = clampMin(num(s.months, 0), 0);
    var rule = items.map(function (it) {
      if (it.mustKeep) return true;
      var cu = clampMin(num(it.cuft, 0), 0);
      return cu * (rate.perCuftMonth * months + rate.perCuftOnce) <= replaceNet(it, s).net;
    });
    var starts = [rule, items.map(function () { return true; }), items.map(function (it) { return !!it.mustKeep; })];

    var best = null;
    starts.forEach(function (st) {
      var r = search(st);
      if (!best || r.plan.total < best.plan.total - 0.005) best = r;
    });
    return best.plan;
  }

  function without(list, item) {
    return list.filter(function (x) { return x !== item; });
  }

  function compare(items, settings, units) {
    var s = Object.assign({}, DEFAULTS, settings || {});
    s.allItems = items;
    units = units || UNITS;

    var must = items.filter(function (it) { return it.mustKeep; });
    var rest = items.filter(function (it) { return !it.mustKeep; });

    var keepAll = plan("all", items, [], s, units);
    var minimal = plan("minimal", must, rest, s, units);
    var smart = smartPlan(items, s, units);

    var plans = [keepAll, smart, minimal];
    var best = plans.reduce(function (a, b) { return b.total < a.total - 0.005 ? b : a; });

    var base = smart.keep.total;
    var perItem = items.map(function (it) {
      var kept = smart.kept.indexOf(it) !== -1;
      // What keeping this item adds to the storage and move bill, given the rest of the best mix.
      var extra = kept
        ? base - keepCost(without(smart.kept, it), s, units).total
        : keepCost(smart.kept.concat([it]), s, units).total - base;
      return { item: it, kept: kept, replace: replaceNet(it, s), keepEach: extra };
    });

    return { settings: s, plans: plans, best: best, smart: smart, perItem: perItem, totalCuft: totalCuft(items) };
  }

  // One pass over months 0..maxMonths: plan totals for the chart, and the first
  // month at which the best mix lets each item go (Infinity if it never does).
  function scan(items, settings, units, maxMonths, chartStep) {
    chartStep = chartStep || 1;
    var curve = [];
    var firstSold = items.map(function () { return Infinity; });
    for (var m = 0; m <= maxMonths; m++) {
      var r = compare(items, Object.assign({}, settings, { months: m }), units);
      if (m % chartStep === 0) curve.push({ months: m, all: r.plans[0].total, smart: r.plans[1].total, minimal: r.plans[2].total });
      r.perItem.forEach(function (p, i) {
        if (!p.kept && firstSold[i] === Infinity) firstSold[i] = m;
      });
    }
    return { curve: curve, firstSold: firstSold };
  }

  // Rerun the plan with every resale price lower and higher by the spread.
  // An item is a close call when its keep-or-sell answer is not the same in
  // all three runs. Pass the base compare() result to skip running it again.
  function resaleCheck(items, settings, units, base) {
    var s = Object.assign({}, DEFAULTS, settings || {});
    var spread = Math.min(90, Math.max(0, num(s.resaleSpread, 0))) / 100;
    base = base || compare(items, s, units);
    if (spread <= 0) return null;

    function shifted(factor) {
      return compare(items.map(function (it) {
        return Object.assign({}, it, { resale: clampMin(num(it.resale, 0), 0) * factor });
      }), s, units);
    }

    var low = shifted(1 - spread);
    var high = shifted(1 + spread);
    var perItem = items.map(function (it, i) {
      var answers = [low.perItem[i].kept, base.perItem[i].kept, high.perItem[i].kept];
      return {
        item: it,
        lowKept: answers[0],
        kept: answers[1],
        highKept: answers[2],
        closeCall: !it.mustKeep && (answers[0] !== answers[1] || answers[1] !== answers[2])
      };
    });
    return {
      spread: spread,
      low: low,
      high: high,
      // Lower resale means less back from selling, so the best mix costs more.
      range: { min: high.smart.total, max: low.smart.total },
      perItem: perItem,
      closeCalls: perItem.filter(function (p) { return p.closeCall; }).map(function (p) { return p.item; })
    };
  }

  var api = {
    UNITS: UNITS,
    PRESETS: PRESETS,
    DEFAULT_ITEMS: DEFAULT_ITEMS,
    DEFAULTS: DEFAULTS,
    pickUnit: pickUnit,
    rentTotal: rentTotal,
    replaceNet: replaceNet,
    keepCost: keepCost,
    compare: compare,
    scan: scan,
    resaleCheck: resaleCheck,
    totalCuft: totalCuft,
    freightPerCuft: freightPerCuft
  };

  root.KeepOrReplace = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
