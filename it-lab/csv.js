/*
 * Small CSV reader for the IT operations tools. Handles quotes, escaped quotes,
 * CRLF, a byte-order mark and comma, semicolon or tab separators.
 * Exposed as window.LabCsv (and module.exports for tests).
 */
(function (root) {
  "use strict";

  function sniff(text) {
    var line = text.split(/\r?\n/)[0] || "";
    var counts = { ",": 0, ";": 0, "\t": 0 }, q = false;
    for (var i = 0; i < line.length; i++) {
      var c = line[i];
      if (c === '"') q = !q;
      else if (!q && counts[c] != null) counts[c]++;
    }
    return counts["\t"] > counts[","] && counts["\t"] >= counts[";"] ? "\t" : counts[";"] > counts[","] ? ";" : ",";
  }

  /* Returns an array of rows, each an array of strings. */
  function parse(text, sep) {
    text = String(text || "").replace(/^\uFEFF/, "");
    sep = sep || sniff(text);
    var rows = [], row = [], cell = "", q = false;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (q) {
        if (c === '"') {
          if (text[i + 1] === '"') { cell += '"'; i++; } else q = false;
        } else cell += c;
      } else if (c === '"') q = true;
      else if (c === sep) { row.push(cell); cell = ""; }
      else if (c === "\n" || c === "\r") {
        if (c === "\r" && text[i + 1] === "\n") i++;
        row.push(cell); cell = "";
        if (row.length > 1 || row[0] !== "") rows.push(row);
        row = [];
      } else cell += c;
    }
    row.push(cell);
    if (row.length > 1 || row[0] !== "") rows.push(row);
    return rows;
  }

  /* Returns { headers, records: [ {header: value} ] }. */
  function records(text) {
    var rows = parse(text);
    if (!rows.length) return { headers: [], records: [] };
    var headers = rows[0].map(function (h) { return h.trim(); });
    var out = [];
    for (var i = 1; i < rows.length; i++) {
      var o = {};
      headers.forEach(function (h, j) { o[h] = (rows[i][j] || "").trim(); });
      out.push(o);
    }
    return { headers: headers, records: out };
  }

  function norm(s) { return String(s).toLowerCase().replace(/[^a-z0-9]/g, ""); }

  /* First header that matches any candidate (exact after normalizing, then contains). */
  function findCol(headers, candidates) {
    var nh = headers.map(norm);
    for (var i = 0; i < candidates.length; i++) {
      var k = nh.indexOf(norm(candidates[i]));
      if (k >= 0) return headers[k];
    }
    for (var j = 0; j < candidates.length; j++) {
      var c = norm(candidates[j]);
      for (var m = 0; m < nh.length; m++) if (nh[m].indexOf(c) >= 0) return headers[m];
    }
    return null;
  }

  /* Parse common date shapes: ISO, US m/d/yyyy, with or without time. Returns ms or NaN. */
  function date(s) {
    s = String(s || "").trim();
    if (!s) return NaN;
    var m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
    if (m) {
      var y = Number(m[3]);
      if (y < 100) y += 2000;
      return Date.UTC(y, Number(m[1]) - 1, Number(m[2]));
    }
    m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    var t = Date.parse(s);
    return t;
  }

  var api = { parse: parse, records: records, findCol: findCol, date: date, norm: norm };
  root.LabCsv = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
