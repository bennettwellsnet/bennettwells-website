/*
 * The shared demo company for the IT operations tools, and the bar that lets
 * a visitor clear the demo and use their own numbers.
 * Exposed as window.LabCompany (and module.exports for tests).
 *
 * Every tool's demo data describes the same fictional firm, so the numbers
 * line up: about 1,000 people, about 1,000 Windows and Mac devices, 1,000
 * Microsoft 365 seats, 150 Copilot seats, one small service desk.
 */
(function (root) {
  "use strict";

  var COMPANY = {
    name: "Larkspur & Vale",
    blurb: "a fictional 1,000-person consulting firm with offices in Richmond and Charlotte",
    people: 1000
  };

  var TOOLS = {
    "device-refresh": { title: "Device Refresh Planner", key: "bw.deviceRefresh.v1" },
    "downtime-cost": { title: "Downtime Cost and DR Planner", key: "bw.downtimeCost.v1" },
    "m365-licenses": { title: "Microsoft 365 License Optimizer", key: "bw.m365Licenses.v1" },
    "desk-staffing": { title: "Service Desk Staffing Calculator", key: "bw.deskStaffing.v1" },
    "jml-tracker": { title: "Joiner, Mover, Leaver Tracker", key: "bw.jmlTracker.v1" },
    "ai-register": { title: "AI Tool Governance Register", key: "bw.aiRegister.v1" }
  };

  function modeKey(tool) { return "bw.mode." + tool; }

  function getMode(tool) {
    try { return root.localStorage.getItem(modeKey(tool)) === "own" ? "own" : "demo"; } catch (e) { return "demo"; }
  }

  function setMode(tool, mode) {
    try { root.localStorage.setItem(modeKey(tool), mode); } catch (e) { /* storage off */ }
  }

  /*
   * opts: { tool, clear(), demo(), erase() }
   * clear: empty the tool and switch to "own"; demo: load the demo; erase: forget saved data.
   */
  function bar(el, opts) {
    if (!el) return { refresh: function () {} };
    el.className = "demo-bar";
    function render() {
      var own = getMode(opts.tool) === "own";
      el.innerHTML = own
        ? '<p><strong>Your data.</strong> Saved in this browser only, never sent anywhere.</p>' +
          '<div class="demo-actions"><button type="button" class="btn small ghost" data-act="demo">Load the demo</button>' +
          '<button type="button" class="btn small ghost" data-act="clear">Clear everything</button></div>'
        : '<p><strong>Demo data:</strong> ' + COMPANY.name + ", " + COMPANY.blurb + ". The same company runs through all six tools.</p>" +
          '<div class="demo-actions"><button type="button" class="btn small" data-act="clear">Clear the demo and use my data</button>' +
          '<button type="button" class="btn small ghost" data-act="reset">Reset the demo</button></div>';
      var c = el.querySelector('[data-act="clear"]'), d = el.querySelector('[data-act="demo"]');
      c.addEventListener("click", function () {
        if (own && !root.confirm("Clear everything you entered in this tool? This cannot be undone.")) return;
        setMode(opts.tool, "own");
        opts.clear();
        render();
      });
      var r = el.querySelector('[data-act="reset"]');
      if (r) r.addEventListener("click", function () { opts.demo(); render(); });
      if (d) d.addEventListener("click", function () {
        if (!root.confirm("Replace your data in this tool with the demo company?")) return;
        setMode(opts.tool, "demo");
        opts.demo();
        render();
      });
    }
    render();
    return {
      refresh: render,
      markOwn: function () { if (getMode(opts.tool) !== "own") { setMode(opts.tool, "own"); render(); } }
    };
  }

  var api = { COMPANY: COMPANY, TOOLS: TOOLS, getMode: getMode, setMode: setMode, bar: bar };
  root.LabCompany = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
