// Tests for storage-move/calc.js. Run with: npm test
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
require("../storage-move/calc.js");
const H = globalThis.StorageHaul;

// A simple trip where every number is easy to check by hand.
function inputs(over) {
  const base = {
    miles: 450, milesPerDay: 450, packDays: 0, people: 1,
    fuelPrice: 3, lodgingOn: false, lodgingRate: 100, taxPct: 10, extras: 0,
    airfareRt: 300, airfareOw: 200, shipping: 2000,
    vehicle: { name: "SUV", daily: 100, drop: 200, mpg: 25, seats: 5, loads: 1, oneWayQuote: 0, quoteIncludesFuel: false },
    truck: { name: "Truck", daily: 50, perMile: 1, mpg: 10, seats: 3, loads: 1, owBase: 500, owPerMile: 2, oneWayQuote: 0, quoteIncludesFuel: false }
  };
  over = over || {};
  return Object.assign({}, base, over, {
    vehicle: Object.assign({}, base.vehicle, over.vehicle),
    truck: Object.assign({}, base.truck, over.truck)
  });
}

function byId(result, id) {
  return result.scenarios.filter((s) => s.id === id)[0];
}

function lineAmount(scenario, label) {
  const found = scenario.lines.filter((l) => l.label === label)[0];
  return found ? found.amount : 0;
}

test("suggestAirfare steps up with distance", () => {
  assert.deepEqual(H.suggestAirfare(0), { rt: 280, ow: 190 });
  assert.deepEqual(H.suggestAirfare(249), { rt: 280, ow: 190 });
  assert.deepEqual(H.suggestAirfare(250), { rt: 360, ow: 240 });
  assert.deepEqual(H.suggestAirfare(1999), { rt: 540, ow: 330 });
  assert.deepEqual(H.suggestAirfare(2000), { rt: 640, ow: 390 });
  assert.deepEqual(H.suggestAirfare("bad"), { rt: 280, ow: 190 });
});

test("suggestShipping prices containers by distance", () => {
  // 10x10 = 2 containers: 2 × (450 + 1.5 × 1000) + 150 + 75 × 2
  assert.deepEqual(H.suggestShipping("10x10", 1000), { containers: 2, amount: 4200 });
  assert.equal(H.suggestShipping("5x5", 0).amount, 450 + 225);
  assert.equal(H.suggestShipping("nope", 0).containers, 1);
});

test("loadsFor falls back safely", () => {
  assert.equal(H.loadsFor("10x30", "car"), 16);
  assert.equal(H.loadsFor("nope", "suv"), H.loadsFor("10x10", "suv"));
  assert.equal(H.loadsFor("10x10", "spaceship"), 1);
});

test("driveBothDays: days away when you drive both ways", () => {
  assert.equal(H.driveBothDays(0, 1, 450, 2), 2, "no driving, just the pack days");
  // Short out-and-backs chain by mileage: 3 loads × 200 miles = 600 miles = 2 days.
  assert.equal(H.driveBothDays(100, 3, 450, 0), 2);
  assert.equal(H.driveBothDays(100, 3, 450, 3), 3, "the driving fits inside the pack days");
  // One leg fits in a day, the round trip does not.
  assert.equal(H.driveBothDays(300, 1, 450, 0), 2);
  assert.equal(H.driveBothDays(300, 1, 450, 2), 3);
  assert.equal(H.driveBothDays(300, 2, 450, 2), 5);
  // 1,000 miles at 450 a day is a 3-day leg.
  assert.equal(H.driveBothDays(1000, 1, 450, 0), 6);
  assert.equal(H.driveBothDays(1000, 1, 450, 2), 8);
  assert.equal(H.driveBothDays(1000, 2, 450, 2), 14);
});

test("flyDriveDaysAway: days away when you fly there and drive back", () => {
  assert.equal(H.flyDriveDaysAway(0, 1, 450, 2), 2);
  assert.equal(H.flyDriveDaysAway(100, 1, 450, 0), 1);
  assert.equal(H.flyDriveDaysAway(100, 2, 450, 0), 2);
  assert.equal(H.flyDriveDaysAway(300, 1, 450, 0), 1);
  assert.equal(H.flyDriveDaysAway(300, 1, 450, 2), 3);
  assert.equal(H.flyDriveDaysAway(1000, 1, 450, 0), 4);
  assert.equal(H.flyDriveDaysAway(1000, 1, 450, 2), 5);
  assert.equal(H.flyDriveDaysAway(1000, 2, 450, 2), 11);
});

test("calculate: each plan's total, worked out by hand", () => {
  const r = H.calculate(inputs());

  // Flights 300 + shipping 2000.
  assert.equal(byId(r, "fly-ship").total, 2300);
  assert.equal(byId(r, "fly-ship").daysAway, 2);

  // 2 days × $100, 10% tax, 900 miles / 25 mpg × $3.
  const dv = byId(r, "drive-vehicle");
  assert.equal(dv.daysAway, 2);
  assert.equal(dv.total, 200 + 20 + 108);

  // 2 days × $50 + 900 miles × $1, 10% tax, 900 / 10 mpg × $3.
  assert.equal(byId(r, "drive-truck").total, 1000 + 100 + 270);

  // One-way ticket 200, 1 day × $100 + $200 drop, 10% tax, 450 / 25 × $3.
  assert.equal(byId(r, "flydrive-vehicle").total, 200 + 300 + 30 + 54);

  // One-way ticket 200, $500 + 450 × $2, 10% tax, 450 / 10 × $3.
  assert.equal(byId(r, "flydrive-truck").total, 200 + 1400 + 140 + 135);

  assert.equal(r.ranked[0].id, "drive-vehicle");
});

test("calculate: people who do not fit in the cab fly", () => {
  const r = H.calculate(inputs({ people: 4 }));
  assert.equal(lineAmount(byId(r, "drive-truck"), "Flights"), 300, "1 person flies round trip");
  assert.equal(lineAmount(byId(r, "drive-vehicle"), "Flights"), 0, "the SUV seats 5");
  // 4 one-way tickets there, plus 1 home for the person the truck cannot seat.
  assert.equal(lineAmount(byId(r, "flydrive-truck"), "Flights"), 1000);
  assert.equal(lineAmount(byId(r, "fly-ship"), "Flights"), 1200);
});

test("calculate: a pasted one-way quote replaces the rate, and can include fuel", () => {
  const r = H.calculate(inputs({ truck: { oneWayQuote: 1000, quoteIncludesFuel: true } }));
  const ft = byId(r, "flydrive-truck");
  assert.equal(lineAmount(ft, "Truck one-way"), 1000);
  assert.equal(lineAmount(ft, "Fuel"), 0);
  assert.equal(ft.total, 200 + 1000 + 100);
});

test("calculate: lodging covers extra nights on the road and the pack days", () => {
  // 1,000 miles at 450 a day: 2 nights per leg, 2 legs, plus 2 pack days.
  const r = H.calculate(inputs({ miles: 1000, packDays: 2, lodgingOn: true, lodgingRate: 100 }));
  const dt = byId(r, "drive-truck");
  assert.equal(dt.nights, 6);
  assert.equal(lineAmount(dt, "Lodging"), 600);
  // Fly there and drive back is one leg on the road.
  assert.equal(byId(r, "flydrive-truck").nights, 4);
  assert.equal(byId(r, "fly-ship").nights, 2);
});

test("calculate: turning lodging off drops it everywhere", () => {
  const r = H.calculate(inputs({ miles: 1000, packDays: 2, lodgingOn: false, lodgingRate: 100 }));
  r.scenarios.forEach((s) => assert.equal(lineAmount(s, "Lodging"), 0, s.id));
});

test("calculate: more loads mean more miles", () => {
  const r = H.calculate(inputs({ truck: { loads: 2 } }));
  assert.equal(byId(r, "drive-truck").milesDriven, 450 * 4);
  assert.equal(byId(r, "flydrive-truck").milesDriven, 450 * 3, "fly there, drive back, go back, drive back");
});

test("calculate: out-of-range and bad input is clamped, never NaN", () => {
  const r = H.calculate(inputs({ miles: -5, people: 0, milesPerDay: 1, taxPct: 400, fuelPrice: "x" }));
  assert.equal(r.miles, 0);
  assert.equal(r.people, 1);
  assert.equal(r.milesPerDay, 50);
  r.scenarios.forEach((s) => {
    assert.ok(Number.isFinite(s.total) && s.total >= 0, s.id);
    s.lines.forEach((l) => assert.ok(Number.isFinite(l.amount) && l.amount >= 0, s.id + " " + l.label));
  });
  assert.doesNotThrow(() => H.calculate());
});

test("present: whole dollars, zero lines dropped, total adds up, ranked cheapest first", () => {
  const view = H.present(H.calculate(H.defaultInputs()));
  assert.equal(view.scenarios.length, 5);
  view.scenarios.forEach((s) => {
    s.lines.forEach((l) => {
      assert.ok(Number.isInteger(l.dollars), s.id);
      assert.notEqual(l.dollars, 0, s.id);
    });
    assert.equal(s.total, s.lines.reduce((t, l) => t + l.dollars, 0), s.id);
  });
  for (let i = 1; i < view.ranked.length; i++) assert.ok(view.ranked[i - 1].total <= view.ranked[i].total);
  assert.equal(view.best, view.ranked[0]);
  assert.equal(view.runnerUp, view.ranked[1]);
});

test("defaultInputs: the example trip matches what the page shows on first load", () => {
  const d = H.defaultInputs();
  assert.equal(d.miles, 1672);
  assert.equal(d.unitId, "10x10");
  assert.equal(d.shipping, H.suggestShipping("10x10", 1672).amount);
  assert.equal(d.airfareRt, H.suggestAirfare(1672).rt);
});

test("time value: $0 a day changes nothing", () => {
  const r = H.calculate(inputs({ dayValue: 0 }));
  r.scenarios.forEach((s) => {
    assert.equal(s.timeCost, 0, s.id);
    assert.equal(s.total, s.cash, s.id);
  });
  const view = H.present(r);
  view.scenarios.forEach((s) => assert.ok(!s.lines.some((l) => l.isTime), s.id + " shows no time line"));
});

test("time value: days away × people × the daily value, added to the cash", () => {
  const r = H.calculate(inputs({ dayValue: 100, people: 2 }));
  // Drive both ways is 2 days away; fly there and drive back is 1.
  const dv = byId(r, "drive-vehicle");
  assert.equal(dv.timeCost, 2 * 2 * 100);
  assert.equal(dv.cash, 200 + 20 + 108);
  assert.equal(dv.total, dv.cash + 400);
  assert.equal(byId(r, "flydrive-vehicle").timeCost, 1 * 2 * 100);
  assert.equal(byId(r, "fly-ship").timeCost, 2 * 2 * 100);
});

test("time value: a high enough day value flips the winner to the faster plan", () => {
  // Cash: drive both ways $328 (2 days) against fly there, drive back $584 (1 day).
  // At $300 a day: $928 against $884.
  const view = H.present(H.calculate(inputs({ dayValue: 300 })));
  assert.equal(view.cashBest.id, "drive-vehicle");
  assert.equal(view.best.id, "flydrive-vehicle");
  assert.equal(view.best.cash, 584);
  assert.equal(view.best.time, 300);
  assert.equal(view.best.total, 884);
  assert.equal(view.dayValue, 300);
});

test("time value: out of range is clamped", () => {
  assert.equal(H.calculate(inputs({ dayValue: -50 })).dayValue, 0);
  assert.equal(H.calculate(inputs({ dayValue: 99999 })).dayValue, 5000);
  assert.equal(H.calculate(inputs({ dayValue: "x" })).dayValue, 0);
});

test("loadsFor and suggestShipping scale to the cubic feet Keep or Replace sends", () => {
  assert.equal(H.loadsFor("10x10", "suv"), 4, "a full 10x10");
  assert.equal(H.loadsFor("10x10", "suv", 396), 3, "396 of 600 cu ft");
  assert.equal(H.loadsFor("10x10", "t15", 396), 1);
  assert.equal(H.loadsFor("10x10", "suv", 0), 4, "no cubic feet means a full unit");
  assert.equal(H.loadsFor("10x10", "car", 10), 1, "never fewer than one load");
  assert.equal(H.suggestShipping("10x10", 1000, 250).containers, 1);
  assert.equal(H.suggestShipping("10x10", 1000, 396).containers, 2);
  assert.deepEqual(H.suggestShipping("10x10", 1000, 0), H.suggestShipping("10x10", 1000));
});

test("fullCuft matches the unit capacity Keep or Replace uses", () => {
  const K = require("../keep-or-replace/calc.js");
  K.UNITS.forEach((u) => assert.equal(H.fullCuft(u.id), u.capacity, u.id));
});
