/* Storage Haul cost model.
   Days away follow the driving, plus any full days you stay to pack.
   Short out-and-backs chain by mileage and can fit inside those pack days.
   A one-way leg longer than a driving day adds a hotel night per extra day.
   A one-way rental is held for the drive home, not for the pack days. */
(function (root) {
  "use strict";

  var UNITS = [
    { id: "5x5", label: "5×5", sqft: 25 },
    { id: "5x10", label: "5×10", sqft: 50 },
    { id: "10x10", label: "10×10", sqft: 100 },
    { id: "10x15", label: "10×15", sqft: 150 },
    { id: "10x20", label: "10×20", sqft: 200 },
    { id: "10x30", label: "10×30", sqft: 300 }
  ];

  /* Loads are a planning guess for a typically full unit, not a measurement. */
  var LOADS = {
    "5x5": { car: 2, suv: 1, minivan: 1, van: 1, t10: 1, t15: 1, t20: 1, t26: 1 },
    "5x10": { car: 4, suv: 2, minivan: 2, van: 1, t10: 1, t15: 1, t20: 1, t26: 1 },
    "10x10": { car: 6, suv: 4, minivan: 3, van: 2, t10: 1, t15: 1, t20: 1, t26: 1 },
    "10x15": { car: 9, suv: 6, minivan: 4, van: 2, t10: 2, t15: 1, t20: 1, t26: 1 },
    "10x20": { car: 12, suv: 8, minivan: 5, van: 3, t10: 2, t15: 2, t20: 1, t26: 1 },
    "10x30": { car: 16, suv: 10, minivan: 7, van: 4, t10: 3, t15: 2, t20: 2, t26: 1 }
  };

  var CONTAINERS = { "5x5": 1, "5x10": 1, "10x10": 2, "10x15": 2, "10x20": 3, "10x30": 4 };

  var VEHICLES = [
    { id: "car", name: "Car", daily: 62, drop: 200, mpg: 32, seats: 5 },
    { id: "suv", name: "SUV", daily: 84, drop: 250, mpg: 24, seats: 5 },
    { id: "minivan", name: "Minivan", daily: 92, drop: 275, mpg: 22, seats: 7 }
  ];

  var TRUCKS = [
    { id: "van", name: "Cargo van", daily: 20, perMile: 0.99, mpg: 14, seats: 2, owBase: 180, owPerMile: 1.29 },
    { id: "t10", name: "10 ft truck", daily: 30, perMile: 1.19, mpg: 12, seats: 3, owBase: 280, owPerMile: 1.59 },
    { id: "t15", name: "15 ft truck", daily: 40, perMile: 1.39, mpg: 10, seats: 3, owBase: 400, owPerMile: 1.89 },
    { id: "t20", name: "20 ft truck", daily: 50, perMile: 1.59, mpg: 9, seats: 3, owBase: 520, owPerMile: 2.19 },
    { id: "t26", name: "26 ft truck", daily: 60, perMile: 1.89, mpg: 8, seats: 3, owBase: 680, owPerMile: 2.49 }
  ];

  function num(value, fallback) {
    var n = typeof value === "number" ? value : parseFloat(value);
    return isFinite(n) ? n : fallback;
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function int(value, fallback, min, max) {
    return clamp(Math.round(num(value, fallback)), min, max);
  }

  function round2(value) {
    return Math.round(value * 100) / 100;
  }

  function legDays(miles, perDay) {
    if (!(miles > 0)) return 0;
    return Math.max(1, Math.ceil(miles / perDay));
  }

  function driveBothDays(miles, loads, perDay, packDays) {
    if (!(miles > 0)) return packDays;
    var leg = legDays(miles, perDay);
    var roundFits = miles * 2 <= perDay;
    var legFits = miles <= perDay;
    /* Short out-and-backs chain by mileage. A stay counts even when the driving fits inside it. */
    if (roundFits) {
      var chained = Math.max(1, Math.ceil((loads * miles * 2) / perDay));
      return packDays === 0 ? chained : Math.max(packDays, chained);
    }
    if (packDays === 0) return loads * leg * 2;
    var first = legFits ? packDays + 1 : packDays + leg * 2;
    return first + (loads - 1) * leg * 2;
  }

  function flyDriveDaysAway(miles, loads, perDay, packDays) {
    if (!(miles > 0)) return packDays;
    var leg = legDays(miles, perDay);
    var halfDay = miles * 2 <= perDay;
    var first;
    if (halfDay) first = Math.max(packDays, 1);
    else if (leg === 1) first = packDays === 0 ? 1 : packDays + 1;
    else first = (packDays > 0 ? packDays : 1) + leg;
    var extra = halfDay ? 1 : leg * 2;
    return first + (loads - 1) * extra;
  }

  function flyDriveRentalDays(miles, loads, perDay) {
    if (!(miles > 0)) return 0;
    var leg = legDays(miles, perDay);
    var halfDay = miles * 2 <= perDay;
    var first = halfDay ? 1 : leg;
    var extra = halfDay ? 1 : leg * 2;
    return Math.max(1, first + (loads - 1) * extra);
  }

  function roadNights(miles, legs, perDay) {
    if (!(miles > 0) || legs < 1) return 0;
    if (miles <= perDay) return 0;
    return legs * (legDays(miles, perDay) - 1);
  }

  function suggestAirfare(miles) {
    var distance = Math.max(0, num(miles, 0));
    if (distance < 250) return { rt: 280, ow: 190 };
    if (distance < 600) return { rt: 360, ow: 240 };
    if (distance < 1200) return { rt: 450, ow: 280 };
    if (distance < 2000) return { rt: 540, ow: 330 };
    return { rt: 640, ow: 390 };
  }

  // Usable cubic feet in a full unit: about three quarters of an 8 ft tall
  // room, the same rule Keep or Replace uses.
  function fullCuft(unitId) {
    var unit = UNITS.filter(function (u) { return u.id === unitId; })[0] || UNITS[2];
    return unit.sqft * 6;
  }

  // Scale a count for a full unit down (or up) to the cubic feet you have.
  // Without cuft, the full-unit count is used.
  function scaled(fullCount, unitId, cuft) {
    var c = num(cuft, 0);
    if (!(c > 0)) return fullCount;
    return Math.max(1, Math.ceil(fullCount * c / fullCuft(unitId) - 1e-9));
  }

  function suggestShipping(unitId, miles, cuft) {
    var containers = scaled(CONTAINERS[unitId] || 1, unitId, cuft);
    var distance = Math.max(0, num(miles, 0));
    var linehaul = containers * (450 + 1.5 * distance);
    var onSite = 150 + 75 * containers;
    return {
      containers: containers,
      amount: Math.round(linehaul + onSite)
    };
  }

  function loadsFor(unitId, vehicleId, cuft) {
    var row = LOADS[unitId] || LOADS["10x10"];
    return scaled(row[vehicleId] || 1, LOADS[unitId] ? unitId : "10x10", cuft);
  }

  function vehicleById(id) {
    for (var i = 0; i < VEHICLES.length; i++) if (VEHICLES[i].id === id) return VEHICLES[i];
    return VEHICLES[1];
  }

  function truckById(id) {
    for (var i = 0; i < TRUCKS.length; i++) if (TRUCKS[i].id === id) return TRUCKS[i];
    return TRUCKS[2];
  }

  function qty(count, singular) {
    return count + " " + singular + (count === 1 ? "" : "s");
  }

  function line(label, amount, note) {
    return { label: label, amount: round2(Math.max(0, amount)), note: note || "" };
  }

  function sum(lines) {
    var total = 0;
    for (var i = 0; i < lines.length; i++) total += lines[i].amount;
    return round2(total);
  }

  function presentScenario(scenario) {
    var shown = [];
    for (var i = 0; i < scenario.lines.length; i++) {
      var dollars = Math.round(scenario.lines[i].amount);
      if (dollars === 0) continue;
      shown.push({
        label: scenario.lines[i].label,
        note: scenario.lines[i].note,
        dollars: dollars,
        isTime: !!scenario.lines[i].isTime
      });
    }
    var total = 0;
    var cash = 0;
    for (var j = 0; j < shown.length; j++) {
      total += shown[j].dollars;
      if (!shown[j].isTime) cash += shown[j].dollars;
    }
    var copy = {};
    for (var key in scenario) if (Object.prototype.hasOwnProperty.call(scenario, key)) copy[key] = scenario[key];
    copy.lines = shown;
    copy.exact = scenario.total;
    copy.total = total;
    copy.cash = cash;
    copy.time = total - cash;
    return copy;
  }

  function rank(scenarios) {
    return scenarios.slice().sort(function (a, b) {
      return a.total - b.total || a.daysAway - b.daysAway || a.milesDriven - b.milesDriven;
    });
  }

  function calculate(raw) {
    raw = raw || {};
    var miles = clamp(num(raw.miles, 0), 0, 10000);
    var perDay = clamp(num(raw.milesPerDay, 450), 50, 1200);
    var packDays = int(raw.packDays, 1, 0, 30);
    var people = int(raw.people, 1, 1, 12);
    var fuelPrice = clamp(num(raw.fuelPrice, 3.45), 0, 20);
    var lodgingOn = raw.lodgingOn !== false;
    var lodgingRate = lodgingOn ? clamp(num(raw.lodgingRate, 140), 0, 2000) : 0;
    var taxPct = clamp(num(raw.taxPct, 12), 0, 40);
    var extras = clamp(num(raw.extras, 0), 0, 100000);
    var airfareRt = clamp(num(raw.airfareRt, 0), 0, 20000);
    var airfareOw = clamp(num(raw.airfareOw, 0), 0, 20000);
    var shipping = clamp(num(raw.shipping, 0), 0, 200000);
    var vehicle = raw.vehicle || vehicleById("suv");
    var truck = raw.truck || truckById("t15");

    var vLoads = int(vehicle.loads, 1, 1, 40);
    var tLoads = int(truck.loads, 1, 1, 40);
    var vSeats = int(vehicle.seats, 5, 1, 12);
    var tSeats = int(truck.seats, 3, 1, 8);
    var vMpg = clamp(num(vehicle.mpg, 24), 1, 80);
    var tMpg = clamp(num(truck.mpg, 10), 1, 40);
    var vDaily = clamp(num(vehicle.daily, 0), 0, 2000);
    var tDaily = clamp(num(truck.daily, 0), 0, 2000);
    var vDrop = clamp(num(vehicle.drop, 0), 0, 5000);
    var tPerMile = clamp(num(truck.perMile, 0), 0, 20);
    var tOwBase = clamp(num(truck.owBase, 0), 0, 20000);
    var tOwPerMile = clamp(num(truck.owPerMile, 0), 0, 20);
    var vQuote = clamp(num(vehicle.oneWayQuote, 0), 0, 100000);
    var tQuote = clamp(num(truck.oneWayQuote, 0), 0, 100000);
    var quoteFuel = !!truck.quoteIncludesFuel;
    var dayValue = clamp(num(raw.dayValue, 0), 0, 5000);

    function fuelCost(driven, mpg) {
      return driven / mpg * fuelPrice;
    }

    function tax(amount) {
      return amount * (taxPct / 100);
    }

    function stayNights() {
      return lodgingOn ? packDays : 0;
    }

    var driveVehicleMiles = miles * 2 * vLoads;
    var driveTruckMiles = miles * 2 * tLoads;
    var flyVehicleMiles = miles * (2 * vLoads - 1);
    var flyTruckMiles = miles * (2 * tLoads - 1);

    var driveVehicleDays = driveBothDays(miles, vLoads, perDay, packDays);
    var driveTruckDays = driveBothDays(miles, tLoads, perDay, packDays);
    var flyVehicleAway = flyDriveDaysAway(miles, vLoads, perDay, packDays);
    var flyTruckAway = flyDriveDaysAway(miles, tLoads, perDay, packDays);
    var flyVehicleRent = flyDriveRentalDays(miles, vLoads, perDay);
    var flyTruckRent = flyDriveRentalDays(miles, tLoads, perDay);

    var driveVehicleNights = roadNights(miles, vLoads * 2, perDay) + stayNights();
    var driveTruckNights = roadNights(miles, tLoads * 2, perDay) + stayNights();
    var flyVehicleNights = roadNights(miles, 2 * vLoads - 1, perDay) + stayNights();
    var flyTruckNights = roadNights(miles, 2 * tLoads - 1, perDay) + stayNights();

    function overflowNote(seats) {
      var extra = Math.max(0, people - seats);
      if (!extra) return "";
      return extra + (extra === 1 ? " person flies" : " people fly") + " because the cab seats " + seats;
    }

    function driveVehicle() {
      var overflow = Math.max(0, people - vSeats);
      var rental = vDaily * driveVehicleDays;
      var lines = [
        line(vehicle.name + " rental", rental, qty(driveVehicleDays, "day") + " · $" + vDaily + "/day"),
        line("Rental tax", tax(rental), taxPct + "%"),
        line("Fuel", fuelCost(driveVehicleMiles, vMpg), Math.round(driveVehicleMiles) + " mi · " + vMpg + " mpg"),
        line("Lodging", driveVehicleNights * lodgingRate, qty(driveVehicleNights, "night") + " · one room"),
        line("Flights", overflow * airfareRt, overflowNote(vSeats)),
        line("Tolls and extras", extras, "")
      ];
      var warnings = [];
      if (vLoads >= 4) warnings.push("This vehicle needs " + vLoads + " trips for the unit. That is a planning guess, and it dominates the cost.");
      if (driveVehicleDays >= 14) warnings.push(driveVehicleDays + " days away. A truck usually finishes a unit this size in one load.");
      if (overflow) warnings.push(overflowNote(vSeats) + " round trip.");
      return {
        id: "drive-vehicle",
        group: "drive",
        title: "Drive both ways",
        vehicleName: vehicle.name,
        loads: vLoads,
        milesDriven: driveVehicleMiles,
        daysAway: driveVehicleDays,
        possessionDays: miles > 0 || packDays > 0 ? Math.max(driveVehicleDays, 1) : 0,
        nights: driveVehicleNights,
        lines: lines,
        total: sum(lines),
        warnings: warnings,
        notes: []
      };
    }

    function driveTruck() {
      var overflow = Math.max(0, people - tSeats);
      var rental = tDaily * driveTruckDays + tPerMile * driveTruckMiles;
      var lines = [
        line(truck.name + " rental", rental, qty(driveTruckDays, "day") + " · $" + tDaily + "/day + $" + tPerMile.toFixed(2) + "/mi"),
        line("Rental tax", tax(rental), taxPct + "%"),
        line("Fuel", fuelCost(driveTruckMiles, tMpg), Math.round(driveTruckMiles) + " mi · " + tMpg + " mpg"),
        line("Lodging", driveTruckNights * lodgingRate, qty(driveTruckNights, "night") + " · one room"),
        line("Flights", overflow * airfareRt, overflowNote(tSeats)),
        line("Tolls and extras", extras, "")
      ];
      var warnings = [];
      if (tLoads >= 3) warnings.push("This truck needs " + tLoads + " trips. A larger truck may do it in one.");
      if (overflow) warnings.push(overflowNote(tSeats) + " round trip.");
      return {
        id: "drive-truck",
        group: "drive",
        title: "Drive both ways",
        vehicleName: truck.name,
        loads: tLoads,
        milesDriven: driveTruckMiles,
        daysAway: driveTruckDays,
        possessionDays: miles > 0 || packDays > 0 ? Math.max(driveTruckDays, 1) : 0,
        nights: driveTruckNights,
        lines: lines,
        total: sum(lines),
        warnings: warnings,
        notes: []
      };
    }

    function flyDriveVehicle() {
      var overflow = Math.max(0, people - vSeats);
      var quoted = vQuote > 0;
      var rental = quoted ? vQuote : vDaily * flyVehicleRent + vDrop;
      var fuel = quoted && vehicle.quoteIncludesFuel ? 0 : fuelCost(flyVehicleMiles, vMpg);
      var flightNote = qty(people, "ticket") + " there";
      if (overflow) flightNote += " · " + qty(overflow, "ticket") + " home";
      else flightNote += " · the party rides home";
      var lines = [
        line("Flights", people * airfareOw + overflow * airfareOw, flightNote),
        line(vehicle.name + " one-way", rental, quoted ? "Pasted quote" : qty(flyVehicleRent, "day") + " · $" + vDaily + "/day + $" + vDrop + " drop"),
        line("Rental tax", tax(rental), taxPct + "%"),
        line("Fuel", fuel, Math.round(flyVehicleMiles) + " mi · " + vMpg + " mpg"),
        line("Lodging", flyVehicleNights * lodgingRate, qty(flyVehicleNights, "night") + " · one room"),
        line("Tolls and extras", extras, "")
      ];
      var notes = ["The rental is priced for the drive home, not the pack days. Paste a quote if you will keep it while you load."];
      var warnings = [];
      if (vLoads >= 4) warnings.push(vLoads + " loads means driving back to the unit after you have already come home.");
      if (miles > 0 && miles < 250) notes.push("This distance is a short drive. The airfare is still included.");
      return {
        id: "flydrive-vehicle",
        group: "flydrive",
        title: "Fly there, drive back",
        vehicleName: vehicle.name,
        loads: vLoads,
        milesDriven: Math.max(0, flyVehicleMiles),
        daysAway: flyVehicleAway,
        possessionDays: flyVehicleRent,
        nights: flyVehicleNights,
        lines: lines,
        total: sum(lines),
        warnings: warnings,
        notes: notes
      };
    }

    function flyDriveTruck() {
      var overflow = Math.max(0, people - tSeats);
      var quoted = tQuote > 0;
      var rental = quoted ? tQuote : tOwBase + tOwPerMile * flyTruckMiles;
      var fuel = quoted && quoteFuel ? 0 : fuelCost(flyTruckMiles, tMpg);
      var rentalNote = quoted
        ? "Pasted one-way quote"
        : "$" + tOwBase + " + $" + tOwPerMile.toFixed(2) + "/mi stand-in";
      var flightNote = qty(people, "ticket") + " there";
      if (overflow) flightNote += " · " + qty(overflow, "ticket") + " home";
      else flightNote += " · the party rides home";
      var lines = [
        line("Flights", people * airfareOw + overflow * airfareOw, flightNote),
        line(truck.name + " one-way", rental, rentalNote),
        line("Rental tax", tax(rental), taxPct + "%"),
        line("Fuel", fuel, quoted && quoteFuel ? "Included in the quote" : Math.round(flyTruckMiles) + " mi · " + tMpg + " mpg"),
        line("Lodging", flyTruckNights * lodgingRate, qty(flyTruckNights, "night") + " · one room"),
        line("Tolls and extras", extras, "")
      ];
      var notes = [];
      if (!quoted) notes.push("One-way truck rates swing by lane. Paste a quote when you have one.");
      if (tLoads > 1) notes.push("Extra loads add the miles to get back to the unit. A standard one-way quote assumes one direct trip.");
      var warnings = [];
      if (miles > 0 && miles < 250) notes.push("This distance is a short drive. The airfare is still included.");
      return {
        id: "flydrive-truck",
        group: "flydrive",
        title: "Fly there, drive back",
        vehicleName: truck.name,
        loads: tLoads,
        milesDriven: Math.max(0, flyTruckMiles),
        daysAway: flyTruckAway,
        possessionDays: flyTruckRent,
        nights: flyTruckNights,
        lines: lines,
        total: sum(lines),
        warnings: warnings,
        notes: notes
      };
    }

    function flyShip() {
      var shipDays = Math.max(2, packDays + 1);
      var nights = stayNights();
      var lines = [
        line("Flights", people * airfareRt, qty(people, "round trip")),
        line("Shipping", shipping, "Freight quote for the contents"),
        line("Lodging", nights * lodgingRate, qty(nights, "night") + " · one room"),
        line("Tolls and extras", 0, "")
      ];
      var warnings = [];
      if (shipping <= 0) warnings.push("Add a shipping quote. A round-trip flight does not move the contents.");
      var notes = ["You fly both ways. A container or freight carrier brings the unit home."];
      if (miles > 0 && miles < 250) notes.push("This distance is a short drive. The airfare is still included.");
      return {
        id: "fly-ship",
        group: "fly",
        title: "Fly both ways and ship",
        vehicleName: "",
        loads: 0,
        milesDriven: 0,
        daysAway: shipDays,
        possessionDays: 0,
        nights: nights,
        lines: lines,
        total: sum(lines),
        warnings: warnings,
        notes: notes
      };
    }

    // Optional: what a day away is worth, per person. Cash stays separate so
    // the page can still say which plan costs the least money.
    function withTime(scenario) {
      scenario.cash = scenario.total;
      var time = line("Your time", scenario.daysAway * people * dayValue,
        qty(scenario.daysAway, "day") + " away · " + (people === 1 ? "1 person" : people + " people") + " · $" + dayValue + "/day");
      time.isTime = true;
      scenario.timeCost = time.amount;
      scenario.lines.push(time);
      scenario.total = round2(scenario.cash + time.amount);
      return scenario;
    }

    var scenarios = [flyShip(), driveVehicle(), driveTruck(), flyDriveVehicle(), flyDriveTruck()].map(withTime);
    return {
      dayValue: dayValue,
      miles: miles,
      milesPerDay: perDay,
      packDays: packDays,
      people: people,
      scenarios: scenarios,
      ranked: rank(scenarios)
    };
  }

  function present(result) {
    var scenarios = result.scenarios.map(presentScenario);
    var ranked = rank(scenarios);
    var byCash = scenarios.slice().sort(function (a, b) {
      return a.cash - b.cash || a.daysAway - b.daysAway || a.milesDriven - b.milesDriven;
    });
    return {
      dayValue: result.dayValue || 0,
      cashBest: byCash[0],
      miles: result.miles,
      milesPerDay: result.milesPerDay,
      packDays: result.packDays,
      people: result.people,
      scenarios: scenarios,
      ranked: ranked,
      best: ranked[0],
      runnerUp: ranked[1]
    };
  }

  function defaultInputs() {
    var miles = 1672;
    var fares = suggestAirfare(miles);
    var ship = suggestShipping("10x10", miles);
    var vehicle = vehicleById("suv");
    var truck = truckById("t15");
    return {
      homeQuery: "Richmond, VA",
      storageQuery: "Denver, CO",
      miles: miles,
      milesPerDay: 450,
      packDays: 2,
      people: 1,
      unitId: "10x10",
      lodgingOn: true,
      lodgingRate: 140,
      fuelPrice: 3.45,
      taxPct: 12,
      extras: 0,
      dayValue: 0,
      airfareMode: "auto",
      airfareRt: fares.rt,
      airfareOw: fares.ow,
      shippingMode: "auto",
      shipping: ship.amount,
      vehicleId: "suv",
      truckId: "t15",
      vehicleLoadsCustom: false,
      truckLoadsCustom: false,
      vehicle: {
        name: vehicle.name,
        daily: vehicle.daily,
        drop: vehicle.drop,
        mpg: vehicle.mpg,
        seats: vehicle.seats,
        loads: loadsFor("10x10", "suv"),
        oneWayQuote: 0,
        quoteIncludesFuel: false
      },
      truck: {
        name: truck.name,
        daily: truck.daily,
        perMile: truck.perMile,
        mpg: truck.mpg,
        seats: truck.seats,
        loads: loadsFor("10x10", "t15"),
        owBase: truck.owBase,
        owPerMile: truck.owPerMile,
        oneWayQuote: 0,
        quoteIncludesFuel: false
      }
    };
  }

  root.StorageHaul = {
    UNITS: UNITS,
    VEHICLES: VEHICLES,
    TRUCKS: TRUCKS,
    calculate: calculate,
    present: present,
    suggestAirfare: suggestAirfare,
    suggestShipping: suggestShipping,
    loadsFor: loadsFor,
    fullCuft: fullCuft,
    vehicleById: vehicleById,
    truckById: truckById,
    defaultInputs: defaultInputs,
    driveBothDays: driveBothDays,
    flyDriveDaysAway: flyDriveDaysAway
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
