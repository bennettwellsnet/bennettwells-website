(function () {
  "use strict";

  var K = window.KeepOrReplace;
  var KEY = "keep-or-replace-v1";
  var SETTINGS = ["rentRaise", "insurance", "adminFee", "moveIn", "miles", "tripCost",
    "freightBase", "freightPerK", "moveQuote", "carCuft", "sellKeep", "buyPct", "priceGrowth", "resaleSpread",
    "disposeCuft", "currentRent"];

  var PLAN_TEXT = {
    all: { title: "Keep everything", text: "Store every item, then move it all." },
    smart: { title: "Best mix", text: "Keep what is cheaper to store and move. Sell the rest and buy again." },
    minimal: { title: "Bare minimum", text: "Keep only what you would never sell. Sell everything else now." }
  };
  var COLORS = { all: "#94a3b8", smart: "#0f2044", minimal: "#c9a84c" };

  // nextId has to be set before fresh() runs, or the example items get NaN ids
  // and their answers all land in the first row.
  var nextId = 1;
  var state = fresh();
  var haulNote = "";
  var renderTimer = 0;

  function fresh() {
    var s = { months: K.DEFAULTS.months, skipUnit: K.DEFAULTS.skipUnit, inUnit: K.DEFAULTS.inUnit, rents: {}, items: [] };
    SETTINGS.forEach(function (k) { s[k] = K.DEFAULTS[k]; });
    K.UNITS.forEach(function (u) { s.rents[u.id] = u.rent; });
    s.items = K.DEFAULT_ITEMS.map(function (it) { return withId(it); });
    return s;
  }

  function withId(it) {
    return {
      id: nextId++,
      name: it.name || "",
      cuft: Number(it.cuft) || 0,
      replace: Number(it.replace) || 0,
      resale: Number(it.resale) || 0,
      mustKeep: !!it.mustKeep
    };
  }

  function $(id) { return document.getElementById(id); }

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === "text") node.textContent = attrs[k];
        else if (k === "class") node.className = attrs[k];
        // Set styles through the DOM, not a style attribute, so the page's
        // security policy can block inline styles.
        else if (k === "style") node.style.cssText = attrs[k];
        else if (attrs[k] === true) node.setAttribute(k, "");
        else if (attrs[k] !== false && attrs[k] != null) node.setAttribute(k, attrs[k]);
      });
    }
    (children || []).forEach(function (c) {
      if (c == null) return;
      node.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
    });
    return node;
  }

  function money(n) {
    var v = Math.round(n);
    var s = "$" + Math.abs(v).toLocaleString("en-US");
    return v < 0 ? "−" + s : s;
  }

  function moneyShort(n) {
    if (Math.abs(n) >= 10000) return "$" + (n / 1000).toFixed(0) + "k";
    if (Math.abs(n) >= 1000) return "$" + (n / 1000).toFixed(1).replace(/\.0$/, "") + "k";
    return money(n);
  }

  function monthsText(m) {
    if (m === 0) return "no storage";
    if (m % 12 === 0) return (m / 12) + (m === 12 ? " year" : " years");
    return m + (m === 1 ? " month" : " months");
  }

  function units() {
    return K.UNITS.map(function (u) {
      var r = Number(state.rents[u.id]);
      return { id: u.id, label: u.label, capacity: u.capacity, rent: isFinite(r) && r >= 0 ? r : u.rent };
    });
  }

  function settings() {
    var s = { months: state.months, skipUnit: state.skipUnit, inUnit: state.inUnit };
    SETTINGS.forEach(function (k) { s[k] = Number(state[k]) || 0; });
    return s;
  }

  // ----- persistence -----
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* private mode */ }
  }

  function restore(saved) {
    if (!saved || typeof saved !== "object") return;
    if (isFinite(saved.months)) state.months = Math.max(0, Math.min(120, Number(saved.months)));
    if (typeof saved.skipUnit === "boolean") state.skipUnit = saved.skipUnit;
    if (typeof saved.inUnit === "boolean") state.inUnit = saved.inUnit;
    SETTINGS.forEach(function (k) { if (isFinite(saved[k]) && saved[k] !== null && saved[k] !== "") state[k] = Number(saved[k]); });
    if (saved.rents) K.UNITS.forEach(function (u) { if (isFinite(saved.rents[u.id])) state.rents[u.id] = Number(saved.rents[u.id]); });
    if (Array.isArray(saved.items)) state.items = saved.items.slice(0, 200).map(withId);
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
    var out = { v: 1, months: state.months, skipUnit: state.skipUnit, inUnit: state.inUnit, rents: state.rents };
    SETTINGS.forEach(function (k) { out[k] = state[k]; });
    out.items = state.items.map(function (it) {
      return { name: it.name, cuft: it.cuft, replace: it.replace, resale: it.resale, mustKeep: it.mustKeep };
    });
    return out;
  }

  // ----- handoff from Storage Haul -----
  // Storage Haul links here with ?haul=<total>&miles=<one-way miles>&plan=<name>.
  // Its total already covers your own travel, so Your trip drops to $0.
  function applyHandoff() {
    var params;
    try { params = new URLSearchParams(window.location.search); } catch (e) { return; }
    if (!params.has("haul")) return;
    var haul = Number(params.get("haul"));
    if (!isFinite(haul) || haul <= 0 || haul > 1000000) return;
    state.moveQuote = Math.round(haul);
    state.tripCost = 0;
    var miles = Number(params.get("miles"));
    if (isFinite(miles) && miles > 0 && miles <= 10000) state.miles = Math.round(miles);
    var plan = String(params.get("plan") || "").replace(/[^\w\s,.()\u00d7-]/g, "").slice(0, 60).trim();
    haulNote = "From Storage Haul" + (plan ? ": " + plan : "") + ", " + money(state.moveQuote) +
      " to bring the whole list home. That price includes your trip, so Your trip is set to $0.";
    try { window.history.replaceState(null, "", window.location.pathname); } catch (e) { /* ignore */ }
  }

  // Link to Storage Haul with the unit that holds the whole list and the miles.
  function haulLink(result) {
    var cu = result.totalCuft;
    if (cu <= 0) return null;
    var u = units();
    var unit = K.pickUnit(cu, u);
    var count = Math.max(1, Math.ceil(cu / unit.capacity));
    var miles = Math.max(0, Math.round(Number(state.miles) || 0));
    return {
      href: "/storage-move/?unit=" + encodeURIComponent(unit.id) + "&miles=" + miles + "&cuft=" + Math.round(cu) + "&from=keep-or-replace",
      label: unit.label + (count > 1 ? " ×" + count : ""),
      miles: miles
    };
  }

  // ----- form wiring -----
  function fillForm() {
    $("months").value = Math.min(48, state.months);
    $("monthsNum").value = state.months;
    SETTINGS.forEach(function (k) { $(k).value = state[k]; });
    $("skipUnit").checked = state.skipUnit;
    $("inUnit").checked = state.inUnit;
    showUnitMode();
    K.UNITS.forEach(function (u) { $("rent-" + u.id).value = state.rents[u.id]; });
  }

  // Already in a unit: ask for the rent you pay now, and hide the sign-up
  // costs and the rent-by-size table, which do not apply.
  function showUnitMode() {
    var on = !!state.inUnit;
    $("current-unit").hidden = !on;
    $("new-unit-costs").hidden = on;
    $("unit-rates").hidden = on;
    $("months-sub").textContent = on ? "until you clear the unit" : "until the new place";
  }

  function buildUnitGrid() {
    var grid = $("unit-grid");
    K.UNITS.forEach(function (u) {
      var input = el("input", { id: "rent-" + u.id, type: "number", inputmode: "decimal", min: "0", step: "1" });
      input.addEventListener("input", function () { state.rents[u.id] = input.value; schedule(); });
      grid.appendChild(el("div", null, [
        el("label", { for: "rent-" + u.id }, [u.label + " ", el("span", { text: u.capacity + " cu ft" })]),
        el("div", { class: "money" }, [el("span", { "aria-hidden": "true", text: "$" }), input])
      ]));
    });
  }

  function buildPresets() {
    var sel = $("preset");
    sel.appendChild(el("option", { value: "", text: "Blank item" }));
    K.PRESETS.forEach(function (p, i) {
      sel.appendChild(el("option", { value: String(i), text: p.name + " · " + p.cuft + " cu ft" }));
    });
  }

  function wire() {
    $("months").addEventListener("input", function () {
      state.months = Number($("months").value);
      $("monthsNum").value = state.months;
      schedule();
    });
    $("monthsNum").addEventListener("input", function () {
      var v = Math.max(0, Math.min(120, Math.round(Number($("monthsNum").value) || 0)));
      state.months = v;
      $("months").value = Math.min(48, v);
      schedule();
    });
    SETTINGS.forEach(function (k) {
      $(k).addEventListener("input", function () {
        state[k] = $(k).value;
        if (k === "moveQuote" || k === "tripCost") haulNote = "";
        schedule();
      });
    });
    $("skipUnit").addEventListener("change", function () { state.skipUnit = $("skipUnit").checked; schedule(); });
    $("inUnit").addEventListener("change", function () { state.inUnit = $("inUnit").checked; showUnitMode(); schedule(); });

    $("add").addEventListener("click", function () {
      var v = $("preset").value;
      var p = v === "" ? { name: "", cuft: 10, replace: 0, resale: 0 } : K.PRESETS[Number(v)];
      var item = withId(p);
      state.items.push(item);
      renderItems();
      schedule();
      var row = document.querySelector('[data-id="' + item.id + '"] input');
      if (row) row.focus();
    });

    $("share").addEventListener("click", copyShareLink);

    $("reset").addEventListener("click", function () {
      state = fresh();
      haulNote = "";
      try { localStorage.removeItem(KEY); } catch (e) { /* ignore */ }
      fillForm();
      renderItems();
      render();
    });
  }

  // ----- item rows -----
  function renderItems() {
    var host = $("item-rows");
    host.textContent = "";
    state.items.forEach(function (it, idx) {
      var nameId = "item-name-" + it.id;
      function field(key, attrs, label) {
        var input = el("input", Object.assign({ "aria-label": label + ", " + (it.name || "item " + (idx + 1)) }, attrs));
        input.value = it[key];
        input.addEventListener("input", function () {
          it[key] = attrs.type === "number" ? input.value : input.value;
          if (key === "name") {
            row.querySelectorAll("input:not([data-k=name]), button").forEach(function (n) {
              var base = n.getAttribute("aria-label").split(",")[0];
              n.setAttribute("aria-label", base + ", " + (input.value || "item " + (idx + 1)));
            });
          }
          schedule();
        });
        input.setAttribute("data-k", key);
        return input;
      }
      var must = el("input", { type: "checkbox", "aria-label": "Never sell, " + (it.name || "item " + (idx + 1)) });
      must.checked = it.mustKeep;
      must.addEventListener("change", function () { it.mustKeep = must.checked; schedule(); });

      var remove = el("button", { type: "button", class: "remove", "aria-label": "Remove, " + (it.name || "item " + (idx + 1)), text: "×" });
      remove.addEventListener("click", function () {
        state.items = state.items.filter(function (x) { return x !== it; });
        renderItems();
        schedule();
      });

      function money$(input) {
        return el("div", { class: "money" }, [el("span", { "aria-hidden": "true", text: "$" }), input]);
      }

      var row = el("div", { class: "item-row", role: "row", "data-id": String(it.id) }, [
        el("span", { role: "cell", class: "c-name", "data-label": "Item" }, [field("name", { id: nameId, type: "text", placeholder: "Item name", maxlength: "60" }, "Name")]),
        el("span", { role: "cell", "data-label": "Cu ft" }, [field("cuft", { type: "number", inputmode: "decimal", min: "0", step: "1" }, "Cubic feet")]),
        el("span", { role: "cell", "data-label": "New price" }, [money$(field("replace", { type: "number", inputmode: "decimal", min: "0", step: "10" }, "New price"))]),
        el("span", { role: "cell", "data-label": "Sells for" }, [money$(field("resale", { type: "number", inputmode: "decimal", min: "0", step: "10" }, "Sells for"))]),
        el("span", { role: "cell", class: "c-must", "data-label": "Never sell" }, [must]),
        el("span", { role: "cell", class: "c-out c-keep", "data-label": "Keep it" }),
        el("span", { role: "cell", class: "c-out c-repl", "data-label": "Replace it" }),
        el("span", { role: "cell", class: "c-answer", "data-label": "Answer" }),
        el("span", { role: "cell", class: "c-remove" }, [remove])
      ]);
      host.appendChild(row);
    });
    if (!state.items.length) {
      host.appendChild(el("p", { class: "note", text: "The list is empty. Add an item, or reset the example." }));
    }
  }

  function spreadText(check) {
    return Math.round(check.spread * 100) + "%";
  }

  // The check moves every resale price at once, so the note says so.
  function closeText(p, check) {
    var pct = spreadText(check);
    if (p.kept && !p.highKept) return "Close call: sell if resale prices run " + pct + " higher";
    if (!p.kept && p.lowKept) return "Close call: keep if resale prices run " + pct + " lower";
    return "Close call: depends on resale prices";
  }

  function updateItemOutputs(result, firstSold, check) {
    result.perItem.forEach(function (p, i) {
      var row = document.querySelector('.item-row[data-id="' + p.item.id + '"]');
      if (!row) return;
      row.querySelector(".c-keep").textContent = money(p.keepEach);
      row.querySelector(".c-repl").textContent = p.item.mustKeep ? "—" : money(p.replace.net);
      var answer = row.querySelector(".c-answer");
      answer.textContent = "";
      var tag, sub;
      if (p.item.mustKeep) {
        tag = el("span", { class: "tag tag-must", text: "Keep" });
        sub = "never sell";
      } else if (p.kept) {
        tag = el("span", { class: "tag tag-keep", text: "Keep" });
        sub = keptText(firstSold[i]);
      } else {
        tag = el("span", { class: "tag tag-sell", text: "Sell" });
        sub = soldText(firstSold[i]);
      }
      answer.appendChild(tag);
      answer.appendChild(el("small", { text: sub }));
      var close = check && check.perItem[i].closeCall;
      if (close) answer.appendChild(el("small", { class: "close", text: closeText(check.perItem[i], check) }));
      row.classList.toggle("is-sell", !p.kept && !p.item.mustKeep);
      row.classList.toggle("is-close", !!close);
    });
  }

  function keptText(first) {
    if (first === Infinity) return "worth keeping at any length";
    if (first <= state.months) return "on the line, keep or sell";
    return "sell instead past " + monthsText(first - 1);
  }

  function soldText(first) {
    if (first === 0) return "sell even with no storage";
    if (first === Infinity) return "sell";
    return "worth keeping under " + monthsText(first);
  }

  // ----- results -----
  function schedule() {
    clearTimeout(renderTimer);
    renderTimer = setTimeout(render, 60);
  }

  function render() {
    var items = state.items.map(function (it) {
      return { id: it.id, name: it.name || "Unnamed item", cuft: Number(it.cuft) || 0, replace: Number(it.replace) || 0, resale: Number(it.resale) || 0, mustKeep: it.mustKeep };
    });
    var s = settings();
    var u = units();
    var result = K.compare(items, s, u);
    var maxM = Math.max(36, Math.min(120, Math.ceil(state.months * 1.5 / 6) * 6));
    var step = maxM > 60 ? 2 : 1;
    var sc = K.scan(items, s, u, Math.max(72, maxM), step);
    var data = sc.curve.filter(function (d) { return d.months <= maxM; });

    var check = K.resaleCheck(items, s, u, result);

    renderVerdict(result, check);
    renderPlans(result);
    renderChart(data, maxM, result);
    updateItemOutputs(result, sc.firstSold, check);
    renderTotals(result, u);
    renderShared(result, u);
    var link = haulLink(result);
    var formLink = $("haul-link");
    if (formLink) formLink.href = link ? link.href : "/storage-move/";
    $("haul-note").textContent = haulNote;
    $("haul-note").hidden = !haulNote;
    save();
  }

  function renderTotals(result, u) {
    var cu = result.totalCuft;
    var unit = K.pickUnit(cu, u);
    var keepAll = result.plans[0].keep;
    $("items-total").textContent = state.items.length + (state.items.length === 1 ? " item, " : " items, ") +
      Math.round(cu).toLocaleString("en-US") + " cu ft" + (unit ? " · fills a " + unit.label + (keepAll.unitCount > 1 ? " ×" + keepAll.unitCount : "") : "");
    if (state.inUnit) {
      $("months-out").textContent = state.months === 0
        ? "You clear the unit now, with no more rent."
        : monthsText(state.months) + " of rent left before you clear the unit.";
    } else {
      $("months-out").textContent = state.months === 0
        ? "No storage: you move straight to the new place."
        : monthsText(state.months) + " of rent before the move.";
    }
    var f = K.freightPerCuft(settings());
    $("freight-out").textContent = Number(state.moveQuote) > 0
      ? "Using your quote as one price for the whole move."
      : "About " + money(f * 100).replace("$", "$") + " per 100 cu ft for " + Number(state.miles || 0).toLocaleString("en-US") + " miles. Stand-in, not a mover's price.";
    var parts = [];
    result.plans.forEach(function (p) {
      var k = p.keep;
      var label = PLAN_TEXT[p.id].title;
      if (k.cuft <= 0) parts.push(label + ": nothing stored");
      else if (k.noUnit) parts.push(label + ": fits in the car, no unit");
      else if (k.unit) parts.push(label + ": " + k.unit.label + (k.unitCount > 1 ? " ×" + k.unitCount : "") + " at " + money(k.unit.rent) + "/mo");
      else if (state.inUnit) parts.push(label + ": unit cleared now");
      else parts.push(label + ": no rent at 0 months");
    });
    $("unit-pick").textContent = parts.join(" · ") + ".";
  }

  // What the Keep it column leaves out, and the next smaller unit if there is one.
  function renderShared(result, u) {
    var out = $("shared-out");
    var k = result.smart.keep;
    var shared = K.sharedKeep(result);
    var lines = [];
    if (state.items.length && shared >= 0.5) {
      var what = [];
      if (k.rent > 0) what.push("rent");
      if (k.insurance > 0) what.push("insurance");
      if (k.fees > 0) what.push("the admin fee");
      if (k.moveIn > 0) what.push("loading the unit");
      if (k.moveOut > 0 && Number(state.moveQuote) > 0) what.push("your moving quote");
      if (k.trip > 0) what.push("your trip");
      lines.push("Keep it leaves out " + money(shared) + " that everything you keep shares" +
        (what.length ? ": " + listText(what) : "") + ". No single item changes it.");
    }
    var d = K.downsize(result, u);
    if (d) {
      lines.push("Let go of " + d.cuft.toLocaleString("en-US") + " cu ft and what you keep fits a " + d.unit.label +
        ", which saves " + money(d.monthly) + " a month.");
    }
    out.textContent = lines.join(" ");
    out.hidden = !lines.length;
  }

  function listText(words) {
    if (words.length < 2) return words.join("");
    return words.slice(0, -1).join(", ") + " and " + words[words.length - 1];
  }

  function renderVerdict(result, check) {
    var v = $("verdict");
    v.textContent = "";
    if (!state.items.length) {
      v.appendChild(el("p", { class: "kicker", text: "Add your things" }));
      v.appendChild(el("h2", { text: "Nothing on the list yet." }));
      return;
    }
    var smart = result.smart;
    var all = result.plans[0];
    var minimal = result.plans[2];
    var optional = state.items.filter(function (it) { return !it.mustKeep; }).length;
    var sellN = smart.letGo.length;
    var keepN = smart.kept.length;
    var head;
    if (sellN === 0) head = "Keep everything";
    else if (sellN === optional) head = "Sell it down to the minimum";
    else head = "Keep " + keepN + ", sell " + sellN;

    v.appendChild(el("p", { class: "kicker", text: "Cheapest over " + monthsText(state.months) }));
    v.appendChild(el("h2", { text: head }));
    v.appendChild(el("p", { class: "price", text: money(smart.total) }));

    var parts = [];
    var dAll = all.total - smart.total;
    var dMin = minimal.total - smart.total;
    if (sellN > 0) parts.push(dAll > 0.5 ? money(dAll) + " less than keeping everything." : "Ties keeping everything.");
    if (sellN < optional) parts.push(dMin > 0.5 ? money(dMin) + " less than selling all but the never-sell items." : "Ties selling down to the minimum.");
    if (sellN > 0 && sellN < optional) {
      parts.push("Sell: " + smart.letGo.map(function (it) { return it.name; }).join(" · ") + ".");
    }
    v.appendChild(el("p", { text: parts.join(" ") }));

    if (check && optional > 0) {
      var pct = spreadText(check);
      var lines = [];
      if (check.closeCalls.length) {
        lines.push((check.closeCalls.length === 1 ? "Close call: " : "Close calls: ") +
          check.closeCalls.map(function (it) { return it.name; }).join(" · ") + ". " +
          (check.closeCalls.length === 1 ? "Its answer changes" : "Their answers change") +
          " if resale prices are " + pct + " lower or higher, so check " +
          (check.closeCalls.length === 1 ? "that price" : "those prices") + " first.");
      } else {
        lines.push("No answer changes if resale prices are " + pct + " lower or higher.");
      }
      var lo = Math.round(check.range.min), hi = Math.round(check.range.max);
      if (hi - lo >= 1) lines.push("Across that range the best mix costs " + money(lo) + " to " + money(hi) + ".");
      v.appendChild(el("p", { class: "close-calls", text: lines.join(" ") }));
    }

    var k = smart.keep;
    var bits = [];
    if (k.cuft > 0) {
      if (k.noUnit) bits.push(state.inUnit
        ? "What you keep fits in the car, so you can clear the unit now."
        : "What you keep fits in the car, so there is no unit to rent.");
      else if (k.unit && state.inUnit) bits.push("What you keep stays in your unit at " + money(k.unit.rent) + " a month.");
      else if (k.unit) bits.push("What you keep fills a " + k.unit.label + (k.unitCount > 1 ? " ×" + k.unitCount : "") + " at " + money(k.unit.rent * k.unitCount) + " a month.");
    }
    if (smart.letGo.length) bits.push("Selling brings in about " + money(smart.replace.sell) + ". Buying again costs about " + money(smart.replace.buy) + ".");
    if (smart.replace.dispose > 0) bits.push("Hauling away what will not sell costs about " + money(smart.replace.dispose) + ".");
    if (bits.length) v.appendChild(el("p", { class: "route", text: bits.join(" ") }));

    var link = haulLink(result);
    if (link) {
      v.appendChild(el("p", { class: "handoff" }, [
        "Moving it yourself? ",
        el("a", { href: link.href, text: "Price the haul for a " + link.label + ", " + link.miles.toLocaleString("en-US") + " miles, in Storage Haul" }),
        ". Send the total back here as your moving quote."
      ]));
    }
  }

  function renderPlans(result) {
    var host = $("plans");
    host.textContent = "";
    var best = result.smart;
    var optional = result.plans[0].kept.filter(function (it) { return !it.mustKeep; }).length;
    // When the best mix keeps everything, or sells down to the minimum, its card
    // would repeat that plan's card line for line. Show one card that says so.
    var sameAs = best.letGo.length === 0 ? "all" : (best.letGo.length === optional && optional > 0 ? "minimal" : null);
    result.plans.forEach(function (p) {
      if (sameAs && p.id === "smart") return;
      var info = PLAN_TEXT[p.id];
      var k = p.keep;
      var lines = [];
      if (k.rent > 0) lines.push(["Storage rent", k.rent, k.unit ? k.unit.label + (k.unitCount > 1 ? " ×" + k.unitCount : "") + ", " + monthsText(state.months) : null]);
      if (k.insurance > 0) lines.push(["Insurance", k.insurance]);
      if (k.fees + k.moveIn > 0) lines.push(["Fees and loading the unit", k.fees + k.moveIn]);
      if (k.moveOut > 0) lines.push(["Moving " + Math.round(k.cuft) + " cu ft", k.moveOut]);
      if (k.trip > 0) lines.push(["Your trip", k.trip]);
      if (k.cuft > 0 && k.noUnit) lines.push(["Rides in your car", 0, Math.round(k.cuft) + " cu ft, no unit or freight"]);
      if (p.letGo.length) {
        lines.push(["Buy " + p.letGo.length + (p.letGo.length === 1 ? " item" : " items") + " again", p.replace.buy]);
        lines.push(["Sell them now", -p.replace.sell]);
        if (p.replace.dispose > 0) lines.push(["Haul away " + p.replace.disposeCount + (p.replace.disposeCount === 1 ? " item" : " items"), p.replace.dispose, "sells for $0"]);
      }

      var list = el("ul", { class: "break" }, lines.map(function (l) {
        return el("li", null, [
          el("span", { text: l[0] }),
          el("span", { class: "break-amt", text: money(l[1]) }),
          l[2] ? el("span", { class: "break-note", text: l[2] }) : null
        ]);
      }));

      var isBest = p.id === "smart" || p.id === sameAs || p.total <= best.total + 0.5;
      var card = el("article", { class: "card-plan" + (isBest ? " is-best" : "") }, [
        el("div", { class: "card-top" }, [
          el("h4", null, [el("span", { class: "swatch", style: "background:" + COLORS[p.id] }), info.title]),
          isBest ? el("span", { class: "pill", text: "Cheapest" }) : null
        ]),
        el("p", { class: "price", text: money(p.total) }),
        el("p", { class: "meta", text: info.text }),
        p.id === sameAs ? el("p", { class: "meta same-as", text: "This is also the best mix." }) : null,
        list,
        !isBest ? el("p", { class: "delta", text: "+" + money(p.total - best.total) + " over the best mix" }) : null
      ]);
      host.appendChild(card);
    });
  }

  // ----- chart -----
  function renderChart(data, maxM, r) {
    var host = $("chart");
    var W = 640, H = 260, L = 50, R = 28, T = 14, B = 34;
    var maxY = 0;
    data.forEach(function (d) { maxY = Math.max(maxY, d.all, d.smart, d.minimal); });
    maxY = niceMax(maxY);
    var x = function (m) { return L + (m / maxM) * (W - L - R); };
    var y = function (v) { return T + (1 - v / maxY) * (H - T - B); };

    var NS = "http://www.w3.org/2000/svg";
    function svgEl(tag, attrs) {
      var n = document.createElementNS(NS, tag);
      Object.keys(attrs).forEach(function (k) { n.setAttribute(k, attrs[k]); });
      return n;
    }
    var svg = svgEl("svg", { viewBox: "0 0 " + W + " " + H, role: "img", class: "chart-svg" });
    svg.setAttribute("aria-label", "Line chart of total cost by months in storage. At " + monthsText(state.months) + ": keep everything " + money(r.plans[0].total) + ", best mix " + money(r.plans[1].total) + ", bare minimum " + money(r.plans[2].total) + ".");

    for (var i = 0; i <= 4; i++) {
      var v = maxY * i / 4;
      svg.appendChild(svgEl("line", { x1: L, x2: W - R, y1: y(v), y2: y(v), class: "grid" }));
      var t = svgEl("text", { x: L - 8, y: y(v) + 4, class: "axis", "text-anchor": "end" });
      t.textContent = moneyShort(v);
      svg.appendChild(t);
    }
    var tickStep = maxM <= 36 ? 6 : maxM <= 72 ? 12 : 24;
    for (var m = 0; m <= maxM; m += tickStep) {
      var tx = svgEl("text", { x: x(m), y: H - B + 18, class: "axis", "text-anchor": "middle" });
      tx.textContent = m === 0 ? "0" : m + " mo";
      svg.appendChild(tx);
    }

    // marker for the chosen month
    var mx = x(Math.min(state.months, maxM));
    svg.appendChild(svgEl("line", { x1: mx, x2: mx, y1: T, y2: H - B, class: "marker" }));

    ["all", "minimal", "smart"].forEach(function (key) {
      var dpath = data.map(function (d, j) { return (j ? "L" : "M") + x(d.months).toFixed(1) + " " + y(d[key]).toFixed(1); }).join(" ");
      svg.appendChild(svgEl("path", { d: dpath, fill: "none", stroke: COLORS[key], "stroke-width": key === "smart" ? 3 : 2.25, "stroke-linejoin": "round", "stroke-linecap": "round", "stroke-dasharray": key === "all" ? "0" : "0" }));
    });
    r.plans.forEach(function (p) {
      svg.appendChild(svgEl("circle", { cx: mx, cy: y(p.total), r: 4.5, fill: COLORS[p.id], stroke: "#fff", "stroke-width": 2 }));
    });

    host.textContent = "";
    host.appendChild(svg);

    // caption: when selling starts to pay off
    var mixFrom = null, minFrom = null;
    for (var c = 0; c < data.length; c++) {
      if (mixFrom === null && data[c].smart < data[c].all - 0.5) mixFrom = data[c].months;
      if (minFrom === null && data[c].minimal < data[c].all - 0.5) minFrom = data[c].months;
    }
    var cap = [];
    if (mixFrom === null) cap.push("Keeping everything is the cheapest plan for the whole chart.");
    else if (mixFrom === 0) cap.push("Selling some things pays off even with no storage, because of the move.");
    else cap.push("Selling some things starts to pay off at about " + monthsText(mixFrom) + ".");
    if (minFrom !== null && minFrom !== mixFrom) cap.push("Selling all but the never-sell items beats keeping everything at about " + monthsText(minFrom) + ".");
    cap.push("The dotted line is your " + monthsText(state.months) + ".");
    $("chart-caption").textContent = cap.join(" ");

    var legend = $("legend");
    legend.textContent = "";
    ["smart", "all", "minimal"].forEach(function (key) {
      legend.appendChild(el("span", null, [el("i", { style: "background:" + COLORS[key] }), PLAN_TEXT[key].title]));
    });
  }

  function niceMax(v) {
    if (v <= 0) return 100;
    var p = Math.pow(10, Math.floor(Math.log10(v)));
    var n = v / p;
    var steps = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
    for (var i = 0; i < steps.length; i++) if (n <= steps[i]) return steps[i] * p;
    return 10 * p;
  }

  // ----- start -----
  buildUnitGrid();
  buildPresets();
  try { restore(JSON.parse(localStorage.getItem(KEY))); } catch (e) { /* keep the example */ }
  var shared = readSharedPlan();
  if (shared && shared.v === 1) {
    var previous = null;
    try { previous = localStorage.getItem(KEY); } catch (e) { /* private mode */ }
    state = fresh();
    restore(shared);
    showSharedBanner(previous);
  }
  applyHandoff();
  fillForm();
  wire();
  renderItems();
  render();

  // Lets photo.js add the items Claude found in a photo.
  window.KeepOrReplaceApp = {
    addItems: function (list) {
      var added = 0;
      (list || []).forEach(function (p) {
        if (state.items.length >= 200) return;
        state.items.push(withId(p));
        added++;
      });
      renderItems();
      schedule();
      return added;
    }
  };
})();

// Menu toggle for small screens. Kept here, not inline, so the page's
// security policy can block inline scripts.
document.getElementById("navToggle").addEventListener("click", function () {
  document.getElementById("navLinks").classList.toggle("open");
  document.getElementById("navToggle").classList.toggle("active");
});
