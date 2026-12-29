/*
 * Shared helpers for the IT operations tools in the Lab.
 * Formatting, safe localStorage, small SVG charts, CSV download and the nav toggle.
 * Exposed as window.Lab. No outside libraries.
 */
(function (root) {
  "use strict";

  var NS = "http://www.w3.org/2000/svg";

  function money(n, digits) {
    if (!isFinite(n)) return "-";
    var d = digits == null ? 0 : digits;
    var neg = n < 0;
    var s = Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
    return (neg ? "-$" : "$") + s;
  }

  function moneyShort(n) {
    if (!isFinite(n)) return "-";
    var a = Math.abs(n), neg = n < 0 ? "-" : "";
    if (a >= 1e6) return neg + "$" + (a / 1e6).toFixed(a >= 1e7 ? 0 : 1) + "M";
    if (a >= 1e3) return neg + "$" + (a / 1e3).toFixed(a >= 1e5 ? 0 : 1) + "K";
    return neg + "$" + Math.round(a);
  }

  function num(n, digits) {
    if (!isFinite(n)) return "-";
    var d = digits == null ? 0 : digits;
    return n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  }

  function pct(n, digits) {
    if (!isFinite(n)) return "-";
    return (n * 100).toFixed(digits == null ? 0 : digits) + "%";
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function load(key, fallback) {
    try {
      var raw = root.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) { return fallback; }
  }

  function save(key, value) {
    try { root.localStorage.setItem(key, JSON.stringify(value)); return true; } catch (e) { return false; }
  }

  function el(name, attrs, text) {
    var n = document.createElementNS(NS, name);
    if (attrs) for (var k in attrs) n.setAttribute(k, attrs[k]);
    if (text != null) n.textContent = text;
    return n;
  }

  function niceMax(v) {
    if (v <= 0) return 1;
    var p = Math.pow(10, Math.floor(Math.log10(v)));
    var f = v / p;
    var nf = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
    return nf * p;
  }

  /*
   * Stacked bar chart.
   * opts: { labels: [...], series: [{ name, color, values: [...] }], format: fn, height, line: { name, color, values } }
   */
  function barChart(svg, opts) {
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    var W = 640, H = opts.height || 260, padL = 54, padR = 12, padT = 18, padB = 30;
    svg.setAttribute("viewBox", "0 0 " + W + " " + H);
    var n = opts.labels.length;
    var totals = opts.labels.map(function (_, i) {
      return opts.series.reduce(function (s, se) { return s + Math.max(0, se.values[i] || 0); }, 0);
    });
    var lineMax = opts.line ? Math.max.apply(null, opts.line.values.filter(function (v) { return v != null && isFinite(v); }).concat([0])) : 0;
    var max = niceMax(Math.max.apply(null, totals.concat([lineMax, 0])));
    if (opts.integer) max = Math.max(4, Math.ceil(max / 4) * 4);
    var fmt = opts.format || moneyShort;
    var plotH = H - padT - padB, plotW = W - padL - padR;
    for (var g = 0; g <= 4; g++) {
      var y = padT + plotH - (plotH * g) / 4;
      svg.appendChild(el("line", { x1: padL, x2: W - padR, y1: y, y2: y, "class": "gridline" }));
      svg.appendChild(el("text", { x: padL - 6, y: y + 4, "text-anchor": "end" }, fmt((max * g) / 4)));
    }
    var slot = plotW / Math.max(1, n), bw = Math.min(46, slot * 0.62);
    for (var i = 0; i < n; i++) {
      var x = padL + slot * i + (slot - bw) / 2, base = padT + plotH;
      opts.series.forEach(function (se) {
        var v = Math.max(0, se.values[i] || 0);
        var h = (plotH * v) / max;
        if (h > 0) {
          var r = el("rect", { x: x, y: base - h, width: bw, height: h, fill: se.color, rx: 2 });
          r.appendChild(el("title", null, opts.labels[i] + " · " + se.name + ": " + fmt(v)));
          svg.appendChild(r);
        }
        base -= h;
      });
      if (totals[i] > 0 && opts.showTotals !== false) {
        svg.appendChild(el("text", { x: x + bw / 2, y: base - 4, "text-anchor": "middle", "class": "val" }, fmt(totals[i])));
      }
      svg.appendChild(el("text", { x: x + bw / 2, y: H - 10, "text-anchor": "middle" }, opts.labels[i]));
    }
    if (opts.line) {
      var pts = [];
      opts.line.values.forEach(function (v, j) {
        if (v == null || !isFinite(v)) return; // gaps stay gaps
        pts.push((padL + slot * j + slot / 2) + "," + (padT + plotH - (plotH * Math.max(0, v)) / max));
      });
      svg.appendChild(el("polyline", { points: pts.join(" "), fill: "none", stroke: opts.line.color, "stroke-width": 2, "stroke-dasharray": "5 4" }));
    }
    svg.appendChild(el("line", { x1: padL, x2: W - padR, y1: padT + plotH, y2: padT + plotH, "class": "axis" }));
  }

  /* Horizontal bars. opts: { rows: [{ label, value, color }], format, max } */
  function hbarChart(svg, opts) {
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    var rowH = 26, W = 640, padL = 170, padR = 70, padT = 6;
    var H = padT * 2 + rowH * Math.max(1, opts.rows.length);
    svg.setAttribute("viewBox", "0 0 " + W + " " + H);
    var max = opts.max || niceMax(Math.max.apply(null, opts.rows.map(function (r) { return r.value; }).concat([0])));
    var fmt = opts.format || moneyShort;
    opts.rows.forEach(function (r, i) {
      var y = padT + i * rowH;
      var w = ((W - padL - padR) * Math.max(0, r.value)) / max;
      var label = r.label.length > 26 ? r.label.slice(0, 25) + "…" : r.label;
      svg.appendChild(el("text", { x: padL - 8, y: y + 17, "text-anchor": "end" }, label));
      svg.appendChild(el("rect", { x: padL, y: y + 5, width: Math.max(0, w), height: rowH - 10, fill: r.color || "#1a3560", rx: 2 }));
      svg.appendChild(el("text", { x: padL + w + 6, y: y + 17, "class": "val" }, fmt(r.value)));
    });
  }

  function legend(container, items) {
    container.textContent = "";
    items.forEach(function (it) {
      var s = document.createElement("span"), i = document.createElement("i");
      i.style.background = it.color; // CSSOM, allowed under a strict style-src
      s.appendChild(i);
      s.appendChild(document.createTextNode(it.name));
      container.appendChild(s);
    });
  }

  function csv(filename, rows) {
    var text = rows.map(function (r) {
      return r.map(function (c) {
        var s = String(c == null ? "" : c);
        if (/^[=+\-@]/.test(s)) s = "'" + s;
        return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
      }).join(",");
    }).join("\n");
    var blob = new Blob([text], { type: "text/csv" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  function download(filename, text, type) {
    var blob = new Blob([text], { type: type || "text/plain" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  function copyText(text, statusEl) {
    var ok = function () { if (statusEl) statusEl.textContent = "Copied."; };
    var bad = function () { if (statusEl) statusEl.textContent = "Select the text and copy it."; };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(ok, bad); else bad();
  }

  function readNum(input, fallback) {
    var v = parseFloat(input.value);
    if (!isFinite(v)) return fallback == null ? 0 : fallback;
    var lo = input.min !== "" ? parseFloat(input.min) : -Infinity;
    var hi = input.max !== "" ? parseFloat(input.max) : Infinity;
    return Math.min(hi, Math.max(lo, v));
  }

  function navToggle() {
    var t = document.getElementById("navToggle"), links = document.getElementById("navLinks");
    if (!t || !links) return;
    t.addEventListener("click", function () { links.classList.toggle("open"); t.classList.toggle("active"); });
  }


  /* Share links: the scenario rides in the URL hash, so nothing is sent to a server. */
  function b64urlEncode(str) {
    var bytes = new TextEncoder().encode(str), bin = "";
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function b64urlDecode(s) {
    s = s.replace(/-/g, "+").replace(/_/g, "/");
    while (s.length % 4) s += "=";
    var bin = atob(s), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  function readShared() {
    var m = (root.location && root.location.hash || "").match(/^#s=([A-Za-z0-9_-]+)$/);
    if (!m) return null;
    try {
      var v = JSON.parse(b64urlDecode(m[1]));
      try { root.history.replaceState(null, "", root.location.pathname + root.location.search); } catch (e) { /* ignore */ }
      return v;
    } catch (e) { return null; }
  }

  /*
   * Adds "Copy share link" and "Print report" to a container.
   * getState returns the scenario to share; note is shown under the buttons.
   */
  function toolbar(container, getState, opts) {
    if (!container) return;
    opts = opts || {};
    container.className = "share-bar";
    container.innerHTML = '<button type="button" class="btn small ghost" data-act="share">Copy share link</button>' +
      '<button type="button" class="btn small ghost" data-act="print">Print report</button><span class="share-msg" role="status"></span>';
    var msg = container.querySelector(".share-msg");
    container.querySelector('[data-act="share"]').addEventListener("click", function () {
      var url = root.location.origin + root.location.pathname + "#s=" + b64urlEncode(JSON.stringify(getState()));
      var done = function (ok) {
        msg.textContent = ok ? "Link copied. Anyone with it sees these numbers" + (opts.shareNote ? "; " + opts.shareNote : ".") : "Copy this link: " + url;
        if (url.length > 8000) msg.textContent += " (It is long; some apps may cut it off.)";
      };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(function () { done(true); }, function () { done(false); });
      else done(false);
    });
    container.querySelector('[data-act="print"]').addEventListener("click", function () { root.print(); });
  }

  function sharedBanner(el, shown) {
    if (!el) return;
    el.hidden = !shown;
    if (shown) el.textContent = "You are looking at a shared scenario. Your changes save in this browser only; reset to the demo any time.";
  }

  root.Lab = {
    money: money, moneyShort: moneyShort, num: num, pct: pct, esc: esc,
    load: load, save: save, barChart: barChart, hbarChart: hbarChart, legend: legend,
    csv: csv, readNum: readNum, navToggle: navToggle, niceMax: niceMax,
    download: download, copyText: copyText,
    readShared: readShared, toolbar: toolbar, sharedBanner: sharedBanner, b64urlEncode: b64urlEncode, b64urlDecode: b64urlDecode
  };
})(typeof window !== "undefined" ? window : globalThis);
