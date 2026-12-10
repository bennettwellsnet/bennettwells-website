// Tests for keep-or-replace/calc.js. Run with: npm test
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const K = require("../keep-or-replace/calc.js");

// Settings that switch off everything a test is not looking at.
function settings(over) {
  return Object.assign({
    months: 12, rentRaise: 0, insurance: 0, adminFee: 0, moveIn: 0,
    miles: 0, tripCost: 0, freightBase: 0, freightPerK: 0, moveQuote: 0,
    carCuft: 0, skipUnit: true, sellKeep: 100, buyPct: 100, priceGrowth: 0
  }, over);
}

function item(name, cuft, replace, resale, mustKeep) {
  return { name: name, cuft: cuft, replace: replace, resale: resale, mustKeep: !!mustKeep };
}

test("pickUnit picks the smallest unit that holds the load", () => {
  assert.equal(K.pickUnit(0), null);
  assert.equal(K.pickUnit(-5), null);
  assert.equal(K.pickUnit(1).id, "5x5");
  assert.equal(K.pickUnit(150).id, "5x5");
  assert.equal(K.pickUnit(151).id, "5x10");
  assert.equal(K.pickUnit(1800).id, "10x30");
  assert.equal(K.pickUnit(5000).id, "10x30", "past the largest unit it still returns the largest");
});

test("rentTotal bills by the month and raises rent after each full year", () => {
  assert.equal(K.rentTotal(100, 0, 8), 0);
  assert.equal(K.rentTotal(100, 12, 8), 1200, "no raise inside the first year");
  assert.equal(K.rentTotal(100, 13, 8), 1308, "month 13 is at the raised rate");
  assert.ok(Math.abs(K.rentTotal(100, 24, 10) - 2520) < 1e-9);
  assert.equal(K.rentTotal(100, 1.5, 0), 200, "a part month is billed as a full month");
});

test("replaceNet grows the buy price over the wait and takes off what you pocket", () => {
  const r = K.replaceNet(item("Sofa", 50, 1000, 200), settings({ months: 12, priceGrowth: 10, sellKeep: 50 }));
  assert.ok(Math.abs(r.buy - 1100) < 1e-9);
  assert.equal(r.sell, 100);
  assert.ok(Math.abs(r.net - 1000) < 1e-9);

  const used = K.replaceNet(item("Sofa", 50, 1000, 0), settings({ months: 0, buyPct: 60 }));
  assert.equal(used.buy, 600, "buying again at 60% of new price");
});

test("keepCost: everything rides in the car, so no unit and no freight", () => {
  const k = K.keepCost([item("Boxes", 50, 0, 0)], settings({ carCuft: 60, insurance: 12, adminFee: 40, moveIn: 350, tripCost: 400, freightBase: 1 }));
  assert.equal(k.fitsInCar, true);
  assert.equal(k.noUnit, true);
  assert.equal(k.unit, null);
  assert.equal(k.total, 0);
});

test("keepCost: fits in the car but you still rent a unit when skipUnit is off", () => {
  const k = K.keepCost([item("Boxes", 50, 0, 0)], settings({ carCuft: 60, skipUnit: false, insurance: 12, adminFee: 40, moveIn: 350, tripCost: 400 }));
  assert.equal(k.unit.id, "5x5");
  assert.equal(k.rent, 70 * 12);
  assert.equal(k.insurance, 144);
  assert.equal(k.fees, 40);
  assert.equal(k.moveIn, 350);
  assert.equal(k.moveOut, 0, "it rides in the car, so no freight");
  assert.equal(k.trip, 0);
  assert.equal(k.total, 840 + 144 + 40 + 350);
});

test("keepCost: unit, freight by the cubic foot, and your trip", () => {
  const s = settings({ carCuft: 60, insurance: 12, adminFee: 40, moveIn: 350, tripCost: 400, miles: 1000, freightBase: 1, freightPerK: 2 });
  const k = K.keepCost([item("Furniture", 200, 0, 0)], s);
  assert.equal(k.unit.id, "5x10");
  assert.equal(k.rent, 1200);
  assert.equal(k.moveOut, 600, "$1 base + $2 per 1,000 miles, times 200 cu ft");
  assert.equal(k.trip, 400);
  assert.equal(k.total, 1200 + 144 + 40 + 350 + 600 + 400);
});

test("keepCost: no storage months means no rent, fees, or loading", () => {
  const k = K.keepCost([item("Furniture", 200, 0, 0)], settings({ months: 0, insurance: 12, adminFee: 40, moveIn: 350, freightBase: 1 }));
  assert.equal(k.unit, null);
  assert.equal(k.rent + k.insurance + k.fees + k.moveIn, 0);
  assert.equal(k.moveOut, 200);
});

test("keepCost: a moving quote is split by volume across the whole list", () => {
  const kept = [item("Half", 200, 0, 0)];
  const all = kept.concat([item("Other half", 200, 0, 0)]);
  const k = K.keepCost(kept, settings({ moveQuote: 1000, freightBase: 99, allItems: all }));
  assert.equal(k.moveOut, 500, "the quote replaces the freight rate");
});

test("keepCost: past the largest unit it rents more than one", () => {
  const k = K.keepCost([item("Whole house", 4000, 0, 0)], settings({ months: 1, adminFee: 40 }));
  assert.equal(k.unit.id, "10x30");
  assert.equal(k.unitCount, 3);
  assert.equal(k.rent, 380 * 3);
  assert.equal(k.fees, 120);
});

test("compare: a bulky cheap item is sold and a small valuable one is kept", () => {
  const items = [
    item("Old bookcase", 120, 60, 0),
    item("Laptop", 2, 1500, 600),
    item("Photos", 5, 0, 0, true)
  ];
  const r = K.compare(items, settings({ miles: 1000, freightBase: 1, freightPerK: 2, insurance: 12 }));
  const kept = r.smart.kept.map((it) => it.name).sort();
  assert.deepEqual(kept, ["Laptop", "Photos"]);
  assert.deepEqual(r.smart.letGo.map((it) => it.name), ["Old bookcase"]);
  assert.equal(r.best.total, r.smart.total);
});

test("compare: the plans are keep everything, best mix, bare minimum", () => {
  const r = K.compare(K.DEFAULT_ITEMS, {});
  assert.deepEqual(r.plans.map((p) => p.id), ["all", "smart", "minimal"]);
  assert.equal(r.plans[0].letGo.length, 0);
  assert.ok(r.plans[2].kept.every((it) => it.mustKeep));
});

// A small seeded random generator so the property test is the same every run.
function rng(seed) {
  return function () {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

test("compare: the best mix never costs more than the other two plans, and keeps every never-sell item", () => {
  const rand = rng(42);
  for (let run = 0; run < 300; run++) {
    const n = 1 + Math.floor(rand() * 12);
    const items = [];
    for (let i = 0; i < n; i++) {
      items.push(item("Item " + i, Math.round(rand() * 120), Math.round(rand() * 2000), Math.round(rand() * 600), rand() < 0.15));
    }
    const s = {
      months: Math.floor(rand() * 60),
      miles: Math.round(rand() * 3000),
      carCuft: Math.round(rand() * 80),
      skipUnit: rand() < 0.5,
      moveQuote: rand() < 0.2 ? Math.round(rand() * 8000) : 0,
      priceGrowth: Math.round(rand() * 10)
    };
    const r = K.compare(items, s);
    const [all, smart, minimal] = r.plans;
    assert.ok(smart.total <= all.total + 0.01, "run " + run + ": best mix costs more than keeping everything");
    assert.ok(smart.total <= minimal.total + 0.01, "run " + run + ": best mix costs more than the bare minimum");
    items.filter((it) => it.mustKeep).forEach((it) => {
      assert.ok(smart.kept.includes(it), "run " + run + ": a never-sell item was sold");
    });
    r.plans.forEach((p) => assert.ok(Number.isFinite(p.total), "run " + run + ": total is not a number"));
  }
});

test("compare: selling for more than the new price is a gain, shown as a negative total", () => {
  // Sells for $225, you pocket 80% ($180), buying new costs $150: a $30 gain.
  const r = K.compare([item("Collectible", 23, 150, 225)], { months: 31, miles: 2952, carCuft: 45, priceGrowth: 0 });
  assert.equal(r.plans[0].total, 0, "it rides in the car, so keeping it is free");
  assert.ok(Math.abs(r.smart.total - -30) < 1e-9);
  assert.equal(r.smart.letGo.length, 1);
});

test("compare: bad input does not produce NaN", () => {
  const items = [item("Odd", "abc", null, undefined), item("Negative", -50, -100, -20)];
  const r = K.compare(items, { months: "x", miles: -10, carCuft: "lots" });
  r.plans.forEach((p) => assert.ok(Number.isFinite(p.total)));
  assert.equal(r.totalCuft, 0, "negative and non-number sizes count as zero");
});

test("scan: one curve point per step, and never-sell items are never sold", () => {
  const items = K.DEFAULT_ITEMS.map((it) => Object.assign({}, it));
  const sc = K.scan(items, {}, undefined, 24, 2);
  assert.equal(sc.curve.length, 13);
  assert.equal(sc.curve[0].months, 0);
  assert.equal(sc.curve[12].months, 24);
  items.forEach((it, i) => {
    if (it.mustKeep) assert.equal(sc.firstSold[i], Infinity, it.name);
  });
});

// With no storage months and $2 per cu ft of freight, each item stands alone:
// keep it if 2 × cu ft is less than its new price minus its resale.
function closeCallList() {
  return [
    item("Armchair", 100, 500, 250),     // keep $200 vs replace $250: keep. At +40% resale, $150: sell.
    item("Watch", 1, 1000, 0),          // keep $2 vs replace $1,000: keep at any resale.
    item("Old shelf", 100, 10, 0),      // keep $200 vs replace $10: sell at any resale.
    item("Photos", 100, 0, 0, true)     // never sell.
  ];
}

const closeSettings = { months: 0, miles: 0, freightBase: 2, freightPerK: 0, tripCost: 0, carCuft: 0, sellKeep: 100, buyPct: 100, priceGrowth: 0 };

test("resaleCheck: an item whose answer flips with resale is a close call", () => {
  const items = closeCallList();
  const check = K.resaleCheck(items, Object.assign({ resaleSpread: 40 }, closeSettings));
  assert.equal(check.spread, 0.4);
  assert.deepEqual(check.closeCalls.map((it) => it.name), ["Armchair"]);
  const chair = check.perItem[0];
  assert.equal(chair.lowKept, true);
  assert.equal(chair.kept, true);
  assert.equal(chair.highKept, false);
  assert.equal(check.perItem[3].closeCall, false, "never-sell items are never close calls");
});

test("resaleCheck: the cost range runs from high resale to low resale", () => {
  const check = K.resaleCheck(closeCallList(), Object.assign({ resaleSpread: 40 }, closeSettings));
  // Low resale: keep the chair ($200) + watch ($2) + photos ($200), sell the shelf ($10).
  assert.equal(check.range.max, 412);
  // High resale: the chair sells for a net $150 instead.
  assert.equal(check.range.min, 362);
});

test("resaleCheck: a small spread finds no close calls, and 0 turns it off", () => {
  const items = closeCallList();
  const small = K.resaleCheck(items, Object.assign({ resaleSpread: 10 }, closeSettings));
  assert.equal(small.closeCalls.length, 0, "the chair needs about 20% more resale to flip");
  assert.equal(K.resaleCheck(items, Object.assign({ resaleSpread: 0 }, closeSettings)), null);
});

test("resaleCheck: the spread is capped at 90% and defaults to 40%", () => {
  assert.equal(K.resaleCheck(closeCallList(), Object.assign({ resaleSpread: 500 }, closeSettings)).spread, 0.9);
  assert.equal(K.resaleCheck(closeCallList(), closeSettings).spread, 0.4);
  assert.equal(K.DEFAULTS.resaleSpread, 40);
});

test("resaleCheck: reuses the base result it is given", () => {
  const items = closeCallList();
  const s = Object.assign({ resaleSpread: 40 }, closeSettings);
  const base = K.compare(items, s);
  const check = K.resaleCheck(items, s, undefined, base);
  assert.deepEqual(check.perItem.map((p) => p.kept), base.perItem.map((p) => p.kept));
});
