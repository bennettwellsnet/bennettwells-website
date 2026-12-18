(function () {
  "use strict";

  var H = window.StorageHaul;
  var KEY = "storage-haul-v1";
  var unitId = "10x10";
  var vehicleId = "suv";
  var truckId = "t15";
  var airfareMode = "auto";
  var shippingMode = "auto";
  var vehicleLoadsCustom = false;
  var truckLoadsCustom = false;
  var homePlace = null;
  var storagePlace = null;
  var searchTimer = 0;
  var searchSeq = 0;
  var fromKeep = false;
  // Cubic feet of a Keep or Replace list, when it sent one. Loads and
  // containers are then scaled to it instead of a full unit.
  var listCuft = 0;

  var GROUPS = [
    {
      id: "fly",
      title: "Fly both ways and ship",
      text: "Everyone flies round trip. A freight quote brings the contents home."
    },
    {
      id: "drive",
      title: "Drive both ways",
      text: "The rental starts at home and comes back with the load. Each extra load is another round trip."
    },
    {
      id: "flydrive",
      title: "Fly there, drive back",
      text: "Everyone flies to the unit. A one-way rental brings the load home. People who fit ride back."
    }
  ];

  function $(id) { return document.getElementById(id); }

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (key) {
        var value = attrs[key];
        if (value == null || value === false) return;
        if (key === "class") node.className = value;
        else if (key === "text") node.textContent = value;
        // Set styles through the DOM, not a style attribute, so the page's
        // security policy can block inline styles.
        else if (key === "style") node.style.cssText = value;
        else node.setAttribute(key, value);
      });
    }
    (children || []).forEach(function (child) {
      if (child == null) return;
      node.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
    });
    return node;
  }

  function money(amount) {
    return Math.round(amount).toLocaleString("en-US", {
      style: "currency",
      currency: "USD",
      maximumFractionDigits: 0
    });
  }

  function qty(count, singular, plural) {
    return count.toLocaleString("en-US") + " " + (count === 1 ? singular : plural || singular + "s");
  }

  function article(name) {
    return /^suv/i.test(name) || /^[aeiou]/i.test(name) ? "an" : "a";
  }

  function titled(name) {
    var word = article(name);
    return word.charAt(0).toUpperCase() + word.slice(1) + " " + name;
  }

  function planName(scenario) {
    if (!scenario.vehicleName) return scenario.title;
    return scenario.title + " in " + article(scenario.vehicleName) + " " + scenario.vehicleName;
  }

  function fieldNumber(id, fallback) {
    var value = parseFloat($(id).value);
    return isFinite(value) ? value : fallback;
  }

  function currentVehicle() {
    var preset = H.vehicleById(vehicleId);
    return {
      name: preset.name,
      daily: fieldNumber("vDaily", preset.daily),
      drop: fieldNumber("vDrop", preset.drop),
      mpg: fieldNumber("vMpg", preset.mpg),
      seats: fieldNumber("vSeats", preset.seats),
      loads: fieldNumber("vehicleLoads", 1),
      oneWayQuote: fieldNumber("vQuote", 0),
      quoteIncludesFuel: $("vQuoteFuel").checked
    };
  }

  function currentTruck() {
    var preset = H.truckById(truckId);
    return {
      name: preset.name,
      daily: fieldNumber("tDaily", preset.daily),
      perMile: fieldNumber("tPerMile", preset.perMile),
      mpg: fieldNumber("tMpg", preset.mpg),
      seats: fieldNumber("tSeats", preset.seats),
      loads: fieldNumber("truckLoads", 1),
      owBase: fieldNumber("tOwBase", preset.owBase),
      owPerMile: fieldNumber("tOwPerMile", preset.owPerMile),
      oneWayQuote: fieldNumber("tQuote", 0),
      quoteIncludesFuel: $("tQuoteFuel").checked
    };
  }

  function readInputs() {
    return {
      miles: fieldNumber("miles", 0),
      milesPerDay: fieldNumber("milesPerDay", 450),
      packDays: fieldNumber("packDays", 0),
      people: fieldNumber("people", 1),
      lodgingOn: $("lodgingOn").checked,
      lodgingRate: fieldNumber("lodging", 0),
      fuelPrice: fieldNumber("fuel", 0),
      taxPct: fieldNumber("tax", 0),
      extras: fieldNumber("extras", 0),
      dayValue: fieldNumber("dayValue", 0),
      airfareRt: fieldNumber("airfareRt", 0),
      airfareOw: fieldNumber("airfareOw", 0),
      shipping: fieldNumber("shipping", 0),
      vehicle: currentVehicle(),
      truck: currentTruck()
    };
  }

  function fillFares() {
    var fares = H.suggestAirfare(fieldNumber("miles", 0));
    $("airfareRt").value = String(fares.rt);
    $("airfareOw").value = String(fares.ow);
    airfareMode = "auto";
  }

  function fillShipping() {
    var ship = H.suggestShipping(unitId, fieldNumber("miles", 0), listCuft);
    $("shipping").value = String(ship.amount);
    shippingMode = "auto";
  }

  function applyVehicleRates() {
    var vehicle = H.vehicleById(vehicleId);
    $("vDaily").value = String(vehicle.daily);
    $("vDrop").value = String(vehicle.drop);
    $("vMpg").value = String(vehicle.mpg);
    $("vSeats").value = String(vehicle.seats);
  }

  function applyTruckRates() {
    var truck = H.truckById(truckId);
    $("tDaily").value = String(truck.daily);
    $("tPerMile").value = String(truck.perMile);
    $("tMpg").value = String(truck.mpg);
    $("tSeats").value = String(truck.seats);
    $("tOwBase").value = String(truck.owBase);
    $("tOwPerMile").value = String(truck.owPerMile);
  }

  function applySuggestedLoads() {
    if (!vehicleLoadsCustom) $("vehicleLoads").value = String(H.loadsFor(unitId, vehicleId, listCuft));
    if (!truckLoadsCustom) $("truckLoads").value = String(H.loadsFor(unitId, truckId, listCuft));
  }

  function paintPressed(container, id) {
    var buttons = container.querySelectorAll("button");
    for (var i = 0; i < buttons.length; i++) {
      var on = buttons[i].getAttribute("data-id") === id;
      buttons[i].classList.toggle("is-on", on);
      buttons[i].setAttribute("aria-pressed", on ? "true" : "false");
    }
  }

  function buildChoices(container, items, selected, onPick) {
    container.textContent = "";
    items.forEach(function (item) {
      var button = el("button", {
        type: "button",
        text: item.label || item.name,
        "data-id": item.id,
        "aria-pressed": item.id === selected ? "true" : "false",
        class: item.id === selected ? "is-on" : ""
      });
      button.addEventListener("click", function () { onPick(item.id); });
      container.appendChild(button);
    });
  }

  function shortName(scenario) {
    if (!scenario.vehicleName) return "Fly and ship";
    var trip = scenario.group === "drive" ? "Drive" : "Drive back";
    var name = scenario.vehicleName.replace(" truck", "");
    return trip + " · " + name;
  }

  function meta(scenario) {
    if (scenario.id === "fly-ship") {
      return qty(scenario.daysAway, "day") + " away · contents ship home";
    }
    return qty(scenario.daysAway, "day") + " away · " +
      Math.round(scenario.milesDriven).toLocaleString("en-US") + " mi · " +
      qty(scenario.loads, "load");
  }

  function routeLine() {
    var home = $("home").value.trim();
    var storage = $("storage").value.trim();
    var places = home && storage ? home + " → " + storage : "One-way distance";
    var unit = H.UNITS.filter(function (item) { return item.id === unitId; })[0];
    var people = Math.max(1, Math.round(fieldNumber("people", 1)));
    return places + " · " +
      Math.round(fieldNumber("miles", 0)).toLocaleString("en-US") + " miles · " +
      (unit ? unit.label : "") + " · " +
      (people === 1 ? "1 person" : people + " people");
  }

  function render() {
    $("lodging").disabled = !$("lodgingOn").checked;
    paintPressed($("unit-choices"), unitId);
    paintPressed($("vehicle-choices"), vehicleId);
    paintPressed($("truck-choices"), truckId);

    var vehicleSuggested = H.loadsFor(unitId, vehicleId, listCuft);
    var truckSuggested = H.loadsFor(unitId, truckId, listCuft);
    $("vehicle-suggest").hidden = Math.round(fieldNumber("vehicleLoads", 1)) === vehicleSuggested;
    $("truck-suggest").hidden = Math.round(fieldNumber("truckLoads", 1)) === truckSuggested;
    $("vehicle-suggest").textContent = "Use " + vehicleSuggested;
    $("truck-suggest").textContent = "Use " + truckSuggested;

    var ship = H.suggestShipping(unitId, fieldNumber("miles", 0), listCuft);
    var unit = H.UNITS.filter(function (item) { return item.id === unitId; })[0];
    var vehicle = H.vehicleById(vehicleId);
    var truck = H.truckById(truckId);
    $("ship-note").textContent = shippingMode === "auto"
      ? "Stand-in for " + ship.containers + (ship.containers === 1 ? " container. " : " containers. ")
      : "Using your quote. ";
    $("fare-note").textContent = airfareMode === "auto"
      ? "Distance stand-in, not a live fare. "
      : "Using your fares. ";
    $("load-hint").textContent = (listCuft > 0
      ? "Your Keep or Replace list, " + Math.round(listCuft).toLocaleString("en-US") + " cu ft, is guessed at "
      : "A full " + unit.label + " is guessed at ") +
      qty(vehicleSuggested, "load") + " in " + article(vehicle.name) + " " + vehicle.name +
      " and " + qty(truckSuggested, "load") + " in " + article(truck.name) + " " + truck.name + ".";
    $("rates-summary").textContent = "Edit rental rates · " + vehicle.name + " $" + $("vDaily").value + "/day · " +
      truck.name + " $" + $("tDaily").value + "/day + $" + Number($("tPerMile").value).toFixed(2) + "/mi";

    fillQuoteLinks();
    var view = H.present(H.calculate(readInputs()));
    renderVerdict(view);
    renderBreakdown(view);
    save();
  }

  var STATE_NAMES = {
    AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado",
    CT: "Connecticut", DE: "Delaware", DC: "DC", FL: "Florida", GA: "Georgia", HI: "Hawaii",
    ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky",
    LA: "Louisiana", ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan",
    MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska",
    NV: "Nevada", NH: "New-Hampshire", NJ: "New-Jersey", NM: "New-Mexico", NY: "New-York",
    NC: "North-Carolina", ND: "North-Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon",
    PA: "Pennsylvania", RI: "Rhode-Island", SC: "South-Carolina", SD: "South-Dakota",
    TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia", WA: "Washington",
    WV: "West-Virginia", WI: "Wisconsin", WY: "Wyoming", PR: "Puerto-Rico"
  };

  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  function pad2(n) { return (n < 10 ? "0" : "") + n; }

  function shiftDate(days) {
    var date = new Date();
    date.setHours(12, 0, 0, 0);
    date.setDate(date.getDate() + days);
    return date;
  }

  function addDays(date, days) {
    var next = new Date(date.getTime());
    next.setDate(next.getDate() + days);
    return next;
  }

  function isoDate(date) {
    return date.getFullYear() + "-" + pad2(date.getMonth() + 1) + "-" + pad2(date.getDate());
  }

  function usDate(date) {
    return pad2(date.getMonth() + 1) + "/" + pad2(date.getDate()) + "/" + date.getFullYear();
  }

  function parseIsoDate(value) {
    var match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ""));
    if (!match) return null;
    var year = Number(match[1]);
    var month = Number(match[2]);
    var day = Number(match[3]);
    var date = new Date(year, month - 1, day, 12, 0, 0, 0);
    if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
    return date;
  }

  function ensureTravelDate() {
    var input = $("travelDate");
    var today = shiftDate(0);
    var latest = shiftDate(330);
    input.min = isoDate(today);
    input.max = isoDate(latest);
    var chosen = parseIsoDate(input.value);
    if (!chosen || chosen < today) input.value = isoDate(shiftDate(14));
    else if (chosen > latest) input.value = isoDate(latest);
  }

  function departDate() {
    ensureTravelDate();
    return parseIsoDate($("travelDate").value);
  }

  function shortDate(date) {
    var text = MONTHS[date.getMonth()] + " " + date.getDate();
    if (date.getFullYear() !== new Date().getFullYear()) text += ", " + date.getFullYear();
    return text;
  }

  function dateRange(start, end) {
    if (start.getFullYear() !== end.getFullYear()) {
      return MONTHS[start.getMonth()] + " " + start.getDate() + ", " + start.getFullYear() +
        "–" + MONTHS[end.getMonth()] + " " + end.getDate() + ", " + end.getFullYear();
    }
    return shortDate(start) + "–" + shortDate(end);
  }

  function partySize() {
    var count = Math.round(fieldNumber("people", 1));
    if (count < 1) return 1;
    if (count > 9) return 9;
    return count;
  }

  function legDays() {
    var miles = fieldNumber("miles", 0);
    var perDay = fieldNumber("milesPerDay", 450);
    if (perDay < 50) perDay = 450;
    if (miles <= 0) return 1;
    return Math.max(1, Math.ceil(miles / perDay));
  }

  function kayakSlug(label) {
    var text = String(label || "").trim();
    var comma = text.indexOf(",");
    var city = (comma === -1 ? text : text.slice(0, comma)).replace(/\./g, "").trim().replace(/\s+/g, "-");
    var region = comma === -1 ? "" : text.slice(comma + 1).trim().replace(/\./g, "");
    var full = STATE_NAMES[region.toUpperCase()] || region.replace(/\s+/g, "-");
    return encodeURIComponent(full ? city + "-" + full : city);
  }

  function flightReturn(start) {
    return addDays(start, Math.max(2, Math.round(fieldNumber("packDays", 0)) + 1));
  }

  function flightSearchUrl(oneWay) {
    var home = $("home").value.trim() || "home";
    var storage = $("storage").value.trim() || "the storage unit";
    var startDate = departDate();
    var start = isoDate(startDate);
    var people = partySize();
    var who = people === 1 ? "" : " for " + people + " adults";
    var query;
    if (oneWay) query = "one way flights from " + home + " to " + storage + " on " + start + who;
    else {
      var end = isoDate(flightReturn(startDate));
      query = "round trip flights from " + home + " to " + storage + " on " + start + " through " + end + who;
    }
    return "https://www.google.com/travel/flights?q=" + encodeURIComponent(query) + "&hl=en&gl=us&curr=USD";
  }

  function carSearchUrl(oneWay) {
    var home = kayakSlug($("home").value);
    var storage = kayakSlug($("storage").value);
    var startDate = departDate();
    var start = isoDate(startDate);
    var end = isoDate(addDays(startDate, oneWay ? legDays() : Math.max(legDays() * 2, 1)));
    var pickup = oneWay ? storage : home;
    var dropoff = oneWay ? home : home;
    return "https://www.kayak.com/cars/" + pickup + "/" + dropoff + "/" + start + "/" + end;
  }

  function fillQuoteLinks() {
    var start = departDate();
    // Without both places, the searches would open with blank cities. Send
    // them to the plain search pages and say how to fill them in.
    var placesSet = !!($("home").value.trim() && $("storage").value.trim());
    var flightEnd = flightReturn(start);
    var driveEnd = addDays(start, legDays());
    var roundEnd = addDays(start, Math.max(legDays() * 2, 1));
    $("quote-dates").textContent = (placesSet ? "" : "Look up both places above to open these searches with your cities. ") +
      "Round-trip flights " + dateRange(start, flightEnd) +
      ". One-way flights leave " + shortDate(start) +
      ". Round-trip car " + dateRange(start, roundEnd) +
      ". One-way car " + dateRange(start, driveEnd) +
      ". Truck pickup " + shortDate(start) + ".";
    $("quote-flight-rt").href = placesSet ? flightSearchUrl(false) : "https://www.google.com/travel/flights?hl=en&gl=us&curr=USD";
    $("quote-flight-ow").href = placesSet ? flightSearchUrl(true) : "https://www.google.com/travel/flights?hl=en&gl=us&curr=USD";
    $("quote-car-rt").href = placesSet ? carSearchUrl(false) : "https://www.kayak.com/cars";
    $("quote-car-ow").href = placesSet ? carSearchUrl(true) : "https://www.kayak.com/cars";
  }

  function openUhaul(oneWay, event) {
    var home = $("home").value.trim();
    var storage = $("storage").value.trim();
    var pickup = oneWay ? storage : home;
    var dropoff = oneWay ? home : "";
    if (!pickup) return;
    if (event) event.preventDefault();
    var win = window.open("", "_blank");
    if (!win) {
      $("lookup-status").textContent = "Allow pop-ups to open U-Haul.";
      return;
    }
    var doc = win.document;
    doc.open();
    doc.write("<!DOCTYPE html><title>Opening U-Haul</title><p>Opening U-Haul…</p>");
    doc.close();
    var form = doc.createElement("form");
    form.method = "POST";
    form.action = "https://www.uhaul.com/EquipmentSearch/";
    var fields = {
      PickupLocation: pickup,
      DropoffLocation: dropoff,
      PickupDate: usDate(departDate()),
      Scenario: "TruckOnly",
      IsActionFrom: "False",
      Latitude: "0",
      Longitude: "0",
      IsAirMessageBeNextDay: "False"
    };
    Object.keys(fields).forEach(function (name) {
      var input = doc.createElement("input");
      input.type = "hidden";
      input.name = name;
      input.value = fields[name];
      form.appendChild(input);
    });
    doc.body.appendChild(form);
    form.submit();
    // Reading location throws as soon as the POST starts, not when the
    // session cookie is stored. Wait after that, then open the rates page.
    var started = Date.now();
    var crossedAt = 0;
    var timer = setInterval(function () {
      if (win.closed) {
        clearInterval(timer);
        return;
      }
      if (!crossedAt) {
        try {
          void win.location.href;
        } catch (err) {
          crossedAt = Date.now();
        }
      }
      var sinceCross = crossedAt ? Date.now() - crossedAt : 0;
      if ((crossedAt && sinceCross >= 2200) || Date.now() - started > 7000) {
        clearInterval(timer);
        win.location.href = "https://www.uhaul.com/Reservations/RatesTrucks/";
      }
    }, 200);
  }

  function renderVerdict(view) {
    var best = view.best;
    var next = view.runnerUp;
    var save = next.total - best.total;
    var detail = save === 0
      ? "Tied with " + planName(next) + "."
      : money(save) + " under " + planName(next) + ". About " + qty(best.daysAway, "day") + " away" +
        (best.milesDriven ? ", " + Math.round(best.milesDriven).toLocaleString("en-US") + " miles driven." : ".");
    var root = $("verdict");
    var timed = view.dayValue > 0;
    root.textContent = "";
    root.appendChild(el("p", { class: "kicker", text: timed ? "Lowest cost, counting your time" : "Lowest cash cost" }));
    root.appendChild(el("h2", { text: planName(best) }));
    root.appendChild(el("p", { class: "price", text: money(best.total) }));
    root.appendChild(el("p", { text: detail }));
    if (timed) {
      var parts = [money(best.cash) + " in cash, plus " + money(best.time) + " of your time."];
      var cheap = view.cashBest;
      if (cheap.id !== best.id) {
        var extraDays = cheap.daysAway - best.daysAway;
        parts.push("Counting cash only, " + planName(cheap) + " is cheapest at " + money(cheap.cash) +
          (extraDays > 0 ? ", but it takes " + qty(extraDays, "more day") + " away." : "."));
      } else {
        parts.push("It is also the cheapest in cash alone.");
      }
      root.appendChild(el("p", { class: "time-note", text: parts.join(" ") }));
    }
    root.appendChild(el("p", { class: "route", text: routeLine() }));
    root.appendChild(el("p", { class: "handoff" }, [
      fromKeep ? (listCuft > 0 ? "Unit size, cubic feet, and miles came from Keep or Replace. " : "Unit size and miles came from Keep or Replace. ") : "Not sure it is all worth hauling? ",
      el("a", { href: keepLink(best), text: (fromKeep ? "Send " : "Use ") + money(best.cash) + (view.dayValue > 0 ? " in cash" : "") + " as the moving quote in Keep or Replace" }),
      fromKeep ? " to see what is worth keeping." : " and see which things to sell instead."
    ]));
  }

  function renderBreakdown(view) {
    var root = $("breakdown");
    root.textContent = "";
    var max = view.ranked[view.ranked.length - 1].total || 1;
    var bars = el("div", { class: "bars" });
    bars.appendChild(el("p", { class: "bar-caption", text: view.dayValue > 0 ? "Longer bar, higher cost, counting your time." : "Longer bar, higher cash cost." }));
    view.scenarios.forEach(function (scenario) {
      var best = scenario.id === view.best.id;
      var width = Math.max(6, Math.round(scenario.total / max * 100));
      var row = el("div", { class: best ? "bar-row is-best" : "bar-row" });
      var name = el("div", { class: "bar-name", text: shortName(scenario) });
      if (best) name.appendChild(el("span", { class: "pill", text: "Lowest" }));
      row.appendChild(name);
      var track = el("div", { class: "bar-track" });
      track.appendChild(el("span", { class: "bar-fill", style: "width:" + width + "%" }));
      row.appendChild(track);
      row.appendChild(el("div", { class: "bar-amt", text: money(scenario.total) }));
      bars.appendChild(row);
    });
    root.appendChild(bars);

    GROUPS.forEach(function (group) {
      var members = view.scenarios.filter(function (scenario) { return scenario.group === group.id; });
      var section = el("section", { class: "group" });
      section.appendChild(el("h3", { text: group.title }));
      section.appendChild(el("p", { text: group.text }));
      var cards = el("div", { class: members.length === 1 ? "cards single" : "cards" });
      members.forEach(function (scenario) { cards.appendChild(card(scenario, scenario.id === view.best.id)); });
      section.appendChild(cards);
      if (members.length === 2 && members[0].total !== members[1].total) {
        var low = members[0].total < members[1].total ? members[0] : members[1];
        var high = low === members[0] ? members[1] : members[0];
        section.appendChild(el("p", {
          class: "delta",
          text: titled(low.vehicleName) + " is " + money(high.total - low.total) + " less than " + article(high.vehicleName) + " " + high.vehicleName + " on this plan."
        }));
      }
      root.appendChild(section);
    });
  }

  function card(scenario, best) {
    var node = el("article", { class: best ? "card-plan is-best" : "card-plan", "data-plan": scenario.id });
    var top = el("div", { class: "card-top" });
    top.appendChild(el("h4", { text: scenario.vehicleName || "Ship it home" }));
    if (best) top.appendChild(el("span", { class: "pill", text: "Lowest" }));
    node.appendChild(top);
    node.appendChild(el("p", { class: "price", text: money(scenario.total) }));
    node.appendChild(el("p", { class: "meta", text: meta(scenario) }));
    var list = el("ul", { class: "break" });
    scenario.lines.forEach(function (item) {
      var row = el("li");
      row.appendChild(el("span", { text: item.label }));
      row.appendChild(el("span", { class: "break-amt", text: money(item.dollars) }));
      if (item.note) row.appendChild(el("span", { class: "break-note", text: item.note }));
      list.appendChild(row);
    });
    node.appendChild(list);
    scenario.warnings.forEach(function (text) { node.appendChild(el("p", { class: "warn", text: text })); });
    scenario.notes.forEach(function (text) { node.appendChild(el("p", { class: "note", text: text })); });
    return node;
  }

  function snapshot() {
    return {
      version: 1,
      unitId: unitId,
      vehicleId: vehicleId,
      truckId: truckId,
      airfareMode: airfareMode,
      shippingMode: shippingMode,
      vehicleLoadsCustom: vehicleLoadsCustom,
      truckLoadsCustom: truckLoadsCustom,
      listCuft: listCuft,
      homePlace: homePlace,
      storagePlace: storagePlace,
      fields: {
        home: $("home").value,
        storage: $("storage").value,
        miles: $("miles").value,
        milesPerDay: $("milesPerDay").value,
        packDays: $("packDays").value,
        people: $("people").value,
        travelDate: $("travelDate").value,
        lodgingOn: $("lodgingOn").checked,
        lodging: $("lodging").value,
        fuel: $("fuel").value,
        tax: $("tax").value,
        extras: $("extras").value,
        dayValue: $("dayValue").value,
        airfareRt: $("airfareRt").value,
        airfareOw: $("airfareOw").value,
        shipping: $("shipping").value,
        vehicleLoads: $("vehicleLoads").value,
        truckLoads: $("truckLoads").value,
        vDaily: $("vDaily").value,
        vDrop: $("vDrop").value,
        vMpg: $("vMpg").value,
        vSeats: $("vSeats").value,
        vQuote: $("vQuote").value,
        vQuoteFuel: $("vQuoteFuel").checked,
        tDaily: $("tDaily").value,
        tPerMile: $("tPerMile").value,
        tMpg: $("tMpg").value,
        tSeats: $("tSeats").value,
        tOwBase: $("tOwBase").value,
        tOwPerMile: $("tOwPerMile").value,
        tQuote: $("tQuote").value,
        tQuoteFuel: $("tQuoteFuel").checked
      }
    };
  }

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(snapshot())); } catch (error) { /* private mode */ }
  }

  function knownId(list, id, fallback) {
    return list.some(function (item) { return item.id === id; }) ? id : fallback;
  }

  // Saved plans can come from a shared link, so only take a place with real coordinates.
  function cleanPlace(place) {
    if (!place || typeof place !== "object") return null;
    var lat = Number(place.lat);
    var lon = Number(place.lon);
    if (!isFinite(lat) || !isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
    return { label: String(place.label || "").slice(0, 120), lat: String(lat), lon: String(lon), country: place.country === "us" ? "us" : "" };
  }

  function cleanCuft(value) {
    var n = Number(value);
    return isFinite(n) && n > 0 && n <= 20000 ? Math.round(n) : 0;
  }

  function restore(saved) {
    if (!saved || saved.version !== 1 || !saved.fields || typeof saved.fields !== "object") return;
    unitId = knownId(H.UNITS, saved.unitId, unitId);
    vehicleId = knownId(H.VEHICLES, saved.vehicleId, vehicleId);
    truckId = knownId(H.TRUCKS, saved.truckId, truckId);
    airfareMode = saved.airfareMode === "manual" ? "manual" : "auto";
    shippingMode = saved.shippingMode === "manual" ? "manual" : "auto";
    vehicleLoadsCustom = !!saved.vehicleLoadsCustom;
    truckLoadsCustom = !!saved.truckLoadsCustom;
    listCuft = cleanCuft(saved.listCuft);
    homePlace = cleanPlace(saved.homePlace);
    storagePlace = cleanPlace(saved.storagePlace);
    var allowed = snapshot().fields;
    Object.keys(saved.fields).forEach(function (id) {
      if (!Object.prototype.hasOwnProperty.call(allowed, id)) return;
      var node = $(id);
      if (!node) return;
      if (node.type === "checkbox") node.checked = !!saved.fields[id];
      else node.value = String(saved.fields[id] == null ? "" : saved.fields[id]).slice(0, 200);
    });
  }

  function placeLabel(item) {
    var address = item.address || {};
    var place = address.city || address.town || address.village || address.hamlet || address.municipality || address.county || item.name;
    var region = address.state || address.country || "";
    if (place && region) return place + ", " + region;
    return String(item.display_name || "").split(",").slice(0, 2).join(",").trim();
  }

  function toPlace(item) {
    return {
      label: placeLabel(item),
      lat: item.lat,
      lon: item.lon,
      country: "us"
    };
  }

  function isUsPlace(place) {
    return !!(place && place.country === "us" && place.lat != null && place.lon != null);
  }

  var US_REGION = {
    alabama: 1, alaska: 1, arizona: 1, arkansas: 1, california: 1, colorado: 1, connecticut: 1,
    delaware: 1, florida: 1, georgia: 1, hawaii: 1, idaho: 1, illinois: 1, indiana: 1, iowa: 1,
    kansas: 1, kentucky: 1, louisiana: 1, maine: 1, maryland: 1, massachusetts: 1, michigan: 1,
    minnesota: 1, mississippi: 1, missouri: 1, montana: 1, nebraska: 1, nevada: 1,
    "new hampshire": 1, "new jersey": 1, "new mexico": 1, "new york": 1, "north carolina": 1,
    "north dakota": 1, ohio: 1, oklahoma: 1, oregon: 1, pennsylvania: 1, "rhode island": 1,
    "south carolina": 1, "south dakota": 1, tennessee: 1, texas: 1, utah: 1, vermont: 1,
    virginia: 1, washington: 1, "west virginia": 1, wisconsin: 1, wyoming: 1,
    "district of columbia": 1, "puerto rico": 1, guam: 1, "american samoa": 1, "virgin islands": 1,
    al: 1, ak: 1, az: 1, ar: 1, ca: 1, co: 1, ct: 1, de: 1, dc: 1, fl: 1, ga: 1, hi: 1, id: 1,
    il: 1, in: 1, ia: 1, ks: 1, ky: 1, la: 1, me: 1, md: 1, ma: 1, mi: 1, mn: 1, ms: 1, mo: 1,
    mt: 1, ne: 1, nv: 1, nh: 1, nj: 1, nm: 1, ny: 1, nc: 1, nd: 1, oh: 1, ok: 1, or: 1, pa: 1,
    ri: 1, sc: 1, sd: 1, tn: 1, tx: 1, ut: 1, vt: 1, va: 1, wa: 1, wv: 1, wi: 1, wy: 1,
    pr: 1, vi: 1, gu: 1, as: 1
  };

  var FOREIGN_REGION = {
    canada: 1, mexico: 1, england: 1, scotland: 1, wales: 1, ireland: 1, "united kingdom": 1,
    uk: 1, britain: 1, "great britain": 1, france: 1, germany: 1, spain: 1, italy: 1,
    ontario: 1, quebec: 1, "british columbia": 1, alberta: 1, manitoba: 1, saskatchewan: 1,
    "nova scotia": 1, "new brunswick": 1, newfoundland: 1, labrador: 1, "prince edward island": 1,
    yukon: 1, nunavut: 1, "northwest territories": 1,
    bc: 1, on: 1, qc: 1, ab: 1, mb: 1, sk: 1, ns: 1, nb: 1, nl: 1, pe: 1, yt: 1, nt: 1, nu: 1
  };

  function foldPlace(text) {
    var raw = String(text || "").trim().toLowerCase().replace(/\./g, "");
    if (raw.normalize) raw = raw.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    return raw;
  }

  function foreignQuery(query) {
    var raw = foldPlace(query);
    var bits = raw.split(",").map(function (part) { return part.trim(); }).filter(Boolean);
    var last = bits[bits.length - 1] || "";
    if (US_REGION[last]) return false;
    if (FOREIGN_REGION[last]) return true;
    if (bits.length === 1) {
      var words = last.split(/\s+/);
      var tail = words[words.length - 1];
      var tail2 = words.slice(-2).join(" ");
      if (US_REGION[last] || US_REGION[tail2] || US_REGION[tail]) return false;
      if (tail === "canada" || tail === "mexico" || tail === "england" || tail === "france" || tail === "uk" || tail2 === "united kingdom" || tail2 === "great britain") return true;
    }
    return false;
  }

  async function searchPlaces(query) {
    if (foreignQuery(query)) return [];
    var response = await fetch("https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&countrycodes=us&limit=5&q=" + encodeURIComponent(query), {
      headers: { Accept: "application/json" }
    });
    if (!response.ok) throw new Error("search failed");
    var items = await response.json();
    return items.filter(function (item) {
      var code = item.address && item.address.country_code;
      return String(code || "").toLowerCase() === "us";
    });
  }

  function showPlaces(list, items, onPick) {
    list.textContent = "";
    if (!items.length) {
      list.appendChild(el("li", { class: "note", text: "No matches in the United States." }));
      list.hidden = false;
      return;
    }
    items.forEach(function (item) {
      var place = toPlace(item);
      var button = el("button", { type: "button", text: place.label });
      button.addEventListener("mousedown", function (event) {
        event.preventDefault();
        onPick(place);
        list.hidden = true;
      });
      list.appendChild(el("li", { role: "option" }, [button]));
    });
    list.hidden = false;
  }

  function watchPlace(inputId, listId, assign) {
    var input = $(inputId);
    var list = $(listId);
    input.addEventListener("input", function () {
      assign(null);
      clearTimeout(searchTimer);
      var query = input.value.trim();
      input.setAttribute("aria-expanded", "false");
      if (query.length < 3) {
        list.hidden = true;
        return;
      }
      var seq = ++searchSeq;
      searchTimer = setTimeout(function () {
        searchPlaces(query).then(function (items) {
          if (seq !== searchSeq) return;
          showPlaces(list, items, function (place) {
            input.value = place.label;
            assign(place);
            input.setAttribute("aria-expanded", "false");
            render();
          });
          input.setAttribute("aria-expanded", "true");
        }).catch(function () {
          list.hidden = true;
        });
      }, 400);
    });
    input.addEventListener("blur", function () {
      setTimeout(function () {
        list.hidden = true;
        input.setAttribute("aria-expanded", "false");
      }, 150);
    });
  }

  function wait(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  async function geocodeFirst(query) {
    var items = await searchPlaces(query);
    return items.length ? toPlace(items[0]) : null;
  }

  async function lookup() {
    var button = $("lookup");
    var status = $("lookup-status");
    button.disabled = true;
    status.textContent = "Looking up the driving route…";
    try {
      var homeQuery = $("home").value.trim();
      var storageQuery = $("storage").value.trim();
      if (!homeQuery) throw new Error("home");
      if (!storageQuery) throw new Error("storage");
      var home = isUsPlace(homePlace) && homePlace.label === homeQuery ? homePlace : null;
      var storage = isUsPlace(storagePlace) && storagePlace.label === storageQuery ? storagePlace : null;
      var fetchedHome = false;
      if (!home) {
        home = await geocodeFirst(homeQuery);
        fetchedHome = true;
      }
      if (!home) throw new Error("home");
      if (!storage) {
        if (fetchedHome) await wait(1100);
        storage = await geocodeFirst(storageQuery);
      }
      if (!storage) throw new Error("storage");
      homePlace = home;
      storagePlace = storage;
      $("home").value = home.label;
      $("storage").value = storage.label;
      var url = "https://router.project-osrm.org/route/v1/driving/" +
        home.lon + "," + home.lat + ";" + storage.lon + "," + storage.lat +
        "?overview=simplified&geometries=geojson";
      var response = await fetch(url);
      if (!response.ok) throw new Error("route");
      var body = await response.json();
      if (body.code === "NoRoute") throw new Error("noroute");
      if (!body.routes || !body.routes.length) throw new Error("route");
      var route = body.routes[0];
      var coords = route.geometry && route.geometry.coordinates;
      if (!coords || !window.StorageHaulUS) throw new Error("route");
      if (StorageHaulUS.leavesCountry(coords)) throw new Error("border");
      var routeMiles = Math.round(route.distance / 1609.344);
      var hours = route.duration / 3600;
      $("miles").value = String(routeMiles);
      if (airfareMode === "auto") fillFares();
      if (shippingMode === "auto") fillShipping();
      var hourLabel = hours < 10 ? hours.toFixed(1) : String(Math.round(hours));
      status.textContent = routeMiles.toLocaleString("en-US") + " miles · about " + hourLabel + " hours of driving.";
      render();
    } catch (error) {
      var code = error && error.message;
      if (code === "home") status.textContent = "Home has to be in the United States.";
      else if (code === "storage") status.textContent = "The storage unit has to be in the United States.";
      else if (code === "border") status.textContent = "That drive leaves the United States, so the miles were not changed.";
      else if (code === "noroute") status.textContent = "There is no driving route between those places inside the United States.";
      else status.textContent = "Distance lookup is unavailable. Enter the miles yourself.";
    } finally {
      button.disabled = false;
    }
  }

  // ----- shareable links -----
  // The plan rides in the part of the link after "#", which browsers never send
  // to the server. It is base64url-encoded JSON, read back through restore().
  var SHARE_PREFIX = "#plan=";

  function encodePlan(obj) {
    var bytes = new TextEncoder().encode(JSON.stringify(obj));
    var bin = "";
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  function decodePlan(text) {
    if (!text || text.length > 30000) return null;
    try {
      var b64 = text.replace(/-/g, "+").replace(/_/g, "/");
      while (b64.length % 4) b64 += "=";
      var bin = atob(b64);
      var bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      var obj = JSON.parse(new TextDecoder().decode(bytes));
      return obj && typeof obj === "object" ? obj : null;
    } catch (e) {
      return null;
    }
  }

  function readSharedPlan() {
    var hash = window.location.hash;
    if (hash.indexOf(SHARE_PREFIX) !== 0) return null;
    var plan = decodePlan(hash.slice(SHARE_PREFIX.length));
    try { window.history.replaceState(null, "", window.location.pathname + window.location.search); } catch (e) { /* ignore */ }
    return plan;
  }

  function shareUrl() {
    return window.location.origin + window.location.pathname + SHARE_PREFIX + encodePlan(sharePayload());
  }

  function copyShareLink() {
    var url = shareUrl();
    var status = $("share-status");
    var box = $("share-url");
    function fallback() {
      box.hidden = false;
      box.value = url;
      box.focus();
      box.select();
      status.textContent = "Copy this link to share the plan.";
    }
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(url).then(function () {
        box.hidden = true;
        status.textContent = "Link copied. Anyone who opens it sees this plan.";
      }, fallback);
    } else {
      fallback();
    }
  }

  // Pasting a shared link into a tab that already shows this page changes only
  // the hash, which does not reload. Reload so the plan is read at start.
  window.addEventListener("hashchange", function () {
    if (window.location.hash.indexOf(SHARE_PREFIX) === 0) window.location.reload();
  });

  // After opening a shared plan, offer the way back to the one saved here before.
  function showSharedBanner(previous) {
    var banner = $("share-banner");
    banner.textContent = "";
    banner.appendChild(document.createTextNode(previous
      ? "You opened a shared plan. It replaces the plan saved in this browser. "
      : "You opened a shared plan. It is now saved in this browser. "));
    if (previous) {
      var undo = el("button", { type: "button", class: "linkish", text: "Go back to my plan" });
      undo.addEventListener("click", function () {
        try { localStorage.setItem(KEY, previous); } catch (e) { /* ignore */ }
        window.location.replace(window.location.pathname);
      });
      banner.appendChild(undo);
    }
    banner.hidden = false;
  }

  function sharePayload() {
    return snapshot();
  }

  // Keep or Replace links here with ?unit=<id>&miles=<one-way miles>.
  function applyHandoff() {
    var params;
    try { params = new URLSearchParams(window.location.search); } catch (error) { return; }
    var unit = params.get("unit");
    var miles = Number(params.get("miles"));
    var unitOk = H.UNITS.some(function (item) { return item.id === unit; });
    var milesOk = params.has("miles") && isFinite(miles) && miles > 0 && miles <= 10000;
    if (!unitOk && !milesOk) return;
    if (unitOk) {
      unitId = unit;
      listCuft = cleanCuft(params.get("cuft"));
      vehicleLoadsCustom = false;
      truckLoadsCustom = false;
      applySuggestedLoads();
    }
    if (milesOk) {
      // Different miles mean the saved cities no longer match the trip.
      if (Math.round(fieldNumber("miles", 0)) !== Math.round(miles)) {
        $("home").value = "";
        $("storage").value = "";
        homePlace = null;
        storagePlace = null;
      }
      $("miles").value = String(Math.round(miles));
      if (airfareMode === "auto") fillFares();
      $("lookup-status").textContent = "Miles from Keep or Replace. Look up the two places to replace them.";
    }
    if (unitOk && shippingMode === "auto") fillShipping();
    fromKeep = params.get("from") === "keep-or-replace";
    try { window.history.replaceState(null, "", window.location.pathname); } catch (error) { /* ignore */ }
  }

  function keepLink(best) {
    var params = "?haul=" + Math.round(best.cash) +
      "&miles=" + Math.max(0, Math.round(fieldNumber("miles", 0))) +
      "&plan=" + encodeURIComponent(planName(best));
    return "/keep-or-replace/" + params;
  }

  function resetExample() {
    fromKeep = false;
    listCuft = 0;
    try { localStorage.removeItem(KEY); } catch (error) { /* ignore */ }
    var fresh = H.defaultInputs();
    unitId = fresh.unitId;
    vehicleId = fresh.vehicleId;
    truckId = fresh.truckId;
    airfareMode = "auto";
    shippingMode = "auto";
    vehicleLoadsCustom = false;
    truckLoadsCustom = false;
    homePlace = null;
    storagePlace = null;
    $("home").value = fresh.homeQuery;
    $("storage").value = fresh.storageQuery;
    $("miles").value = String(fresh.miles);
    $("milesPerDay").value = String(fresh.milesPerDay);
    $("packDays").value = String(fresh.packDays);
    $("people").value = String(fresh.people);
    $("travelDate").value = isoDate(shiftDate(14));
    $("lodgingOn").checked = true;
    $("lodging").value = String(fresh.lodgingRate);
    $("fuel").value = String(fresh.fuelPrice);
    $("tax").value = String(fresh.taxPct);
    $("extras").value = "0";
    $("dayValue").value = "0";
    $("vQuote").value = "0";
    $("tQuote").value = "0";
    $("vQuoteFuel").checked = false;
    $("tQuoteFuel").checked = false;
    applyVehicleRates();
    applyTruckRates();
    applySuggestedLoads();
    fillFares();
    fillShipping();
    $("lookup-status").textContent = "Preset distance inside the United States, about 30 hours of driving. Look it up to replace it.";
    render();
  }

  buildChoices($("unit-choices"), H.UNITS, unitId, function (id) {
    unitId = id;
    // Picking a size by hand means a full unit of that size, not the list.
    listCuft = 0;
    applySuggestedLoads();
    if (shippingMode === "auto") fillShipping();
    render();
  });
  buildChoices($("vehicle-choices"), H.VEHICLES, vehicleId, function (id) {
    vehicleId = id;
    applyVehicleRates();
    applySuggestedLoads();
    render();
  });
  buildChoices($("truck-choices"), H.TRUCKS, truckId, function (id) {
    truckId = id;
    applyTruckRates();
    applySuggestedLoads();
    render();
  });

  $("planner").addEventListener("submit", function (event) { event.preventDefault(); });
  $("planner").addEventListener("input", function (event) {
    var id = event.target.id;
    if (id === "airfareRt" || id === "airfareOw") airfareMode = "manual";
    if (id === "shipping") shippingMode = "manual";
    if (id === "vehicleLoads") vehicleLoadsCustom = true;
    if (id === "truckLoads") truckLoadsCustom = true;
    if (id === "miles") {
      if (airfareMode === "auto") fillFares();
      if (shippingMode === "auto") fillShipping();
    }
    render();
  });

  $("use-fares").addEventListener("click", function () {
    fillFares();
    render();
  });
  $("use-shipping").addEventListener("click", function () {
    fillShipping();
    render();
  });
  $("vehicle-suggest").addEventListener("click", function () {
    vehicleLoadsCustom = false;
    applySuggestedLoads();
    render();
  });
  $("truck-suggest").addEventListener("click", function () {
    truckLoadsCustom = false;
    applySuggestedLoads();
    render();
  });
  $("lookup").addEventListener("click", lookup);
  $("quote-uhaul-rt").addEventListener("click", function (event) { openUhaul(false, event); });
  $("quote-uhaul-ow").addEventListener("click", function (event) { openUhaul(true, event); });
  $("reset").addEventListener("click", resetExample);
  $("share").addEventListener("click", copyShareLink);

  watchPlace("home", "home-list", function (place) { homePlace = place; });
  watchPlace("storage", "storage-list", function (place) { storagePlace = place; });

  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape") {
      $("home-list").hidden = true;
      $("storage-list").hidden = true;
    }
  });

  try { restore(JSON.parse(localStorage.getItem(KEY))); } catch (error) { /* keep the example */ }
  var shared = readSharedPlan();
  if (shared && shared.version === 1 && shared.fields) {
    var previous = null;
    try { previous = localStorage.getItem(KEY); } catch (error) { /* private mode */ }
    restore(shared);
    showSharedBanner(previous);
  }
  applyHandoff();
  render();
})();

// Menu toggle for small screens. Kept here, not inline, so the page's
// security policy can block inline scripts.
document.getElementById("navToggle").addEventListener("click", function () {
  document.getElementById("navLinks").classList.toggle("open");
  document.getElementById("navToggle").classList.toggle("active");
});
