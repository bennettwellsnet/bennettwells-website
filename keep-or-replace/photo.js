// Add from photo: send a picture to /api/identify, review what Claude found,
// and add the checked items to the list. The endpoint is behind Cloudflare
// Access, so only the site owner can use it.
(function () {
  "use strict";

  var MAX_EDGE = 1568; // Claude's sweet spot; larger photos only cost more
  var QUALITY = 0.85;

  function $(id) { return document.getElementById(id); }

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "text") node.textContent = attrs[k];
      else if (k === "class") node.className = attrs[k];
      else if (attrs[k] === true) node.setAttribute(k, "");
      else if (attrs[k] !== false && attrs[k] != null) node.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) {
      if (c == null) return;
      node.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
    });
    return node;
  }

  function money(n) { return "$" + Math.round(n).toLocaleString("en-US"); }

  var input = $("photo-input");
  var button = $("photo-btn");
  var status = $("photo-status");
  var review = $("photo-review");
  if (!input || !button) return;

  function setStatus(text, isError) {
    status.textContent = text || "";
    status.classList.toggle("photo-error", !!isError);
  }

  function showSignin() {
    status.textContent = "";
    status.classList.add("photo-error");
    status.appendChild(document.createTextNode("Photo lookup is only for the site owner. "));
    status.appendChild(el("a", { href: "/api/identify/signin", text: "Sign in" }));
    status.appendChild(document.createTextNode(" to use it."));
  }

  // Shrink the photo in the browser so the upload is small and quick.
  function shrink(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        var scale = Math.min(1, MAX_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
        var w = Math.max(1, Math.round(img.naturalWidth * scale));
        var h = Math.max(1, Math.round(img.naturalHeight * scale));
        var canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        canvas.getContext("2d").drawImage(img, 0, 0, w, h);
        var dataUrl = canvas.toDataURL("image/jpeg", QUALITY);
        resolve({ preview: url, data: dataUrl.slice(dataUrl.indexOf(",") + 1) });
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error("That file could not be read as a photo."));
      };
      img.src = url;
    });
  }

  function renderReview(items, preview) {
    review.textContent = "";
    review.hidden = false;
    var head = el("div", { class: "photo-head" }, [
      el("img", { src: preview, alt: "The photo you sent", class: "photo-thumb" }),
      el("div", {}, [
        el("h3", { text: items.length ? "Found " + items.length + (items.length === 1 ? " item" : " items") : "No items found" }),
        el("p", { class: "hint", text: items.length
          ? "Sizes and prices are Claude's estimates from the photo. Uncheck anything it got wrong. You can edit every number after it is added."
          : "Try a closer or better-lit photo." })
      ])
    ]);
    review.appendChild(head);
    if (!items.length) return;

    var list = el("ul", { class: "photo-list" });
    var boxes = [];
    items.forEach(function (it, i) {
      var id = "photo-item-" + i;
      var box = el("input", { type: "checkbox", id: id, checked: true });
      boxes.push(box);
      var meta = it.cuft + " cu ft · new " + money(it.replace) + " · sells for " + money(it.resale);
      list.appendChild(el("li", { class: "photo-item conf-" + it.confidence }, [
        box,
        el("label", { for: id }, [
          el("span", { class: "photo-name", text: it.name }),
          el("span", { class: "photo-meta", text: meta }),
          it.note || it.confidence !== "high"
            ? el("span", { class: "photo-note", text: [it.confidence !== "high" ? it.confidence + " confidence" : "", it.note].filter(Boolean).join(". ") })
            : null
        ])
      ]));
    });
    review.appendChild(list);

    var add = el("button", { type: "button", class: "lookup", text: "Add checked items" });
    var cancel = el("button", { type: "button", class: "linkish", text: "Cancel" });
    add.addEventListener("click", function () {
      var picked = items.filter(function (_, i) { return boxes[i].checked; }).map(function (it) {
        return { name: it.name, cuft: it.cuft, replace: it.replace, resale: it.resale, mustKeep: false };
      });
      var n = window.KeepOrReplaceApp ? window.KeepOrReplaceApp.addItems(picked) : 0;
      close();
      setStatus(n ? "Added " + n + (n === 1 ? " item" : " items") + " to the list." : "Nothing added.");
    });
    cancel.addEventListener("click", function () { close(); setStatus(""); });
    review.appendChild(el("div", { class: "photo-actions" }, [add, cancel]));
  }

  function close() {
    var img = review.querySelector("img");
    if (img) URL.revokeObjectURL(img.src);
    review.textContent = "";
    review.hidden = true;
  }

  button.addEventListener("click", function () { input.click(); });

  input.addEventListener("change", function () {
    var file = input.files && input.files[0];
    input.value = "";
    if (!file) return;
    close();
    button.disabled = true;
    setStatus("Looking at the photo. This takes 10 to 30 seconds.");
    var preview = "";
    shrink(file).then(function (shot) {
      preview = shot.preview;
      return fetch("/api/identify", {
        method: "POST",
        credentials: "same-origin",
        redirect: "manual",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image: shot.data, mediaType: "image/jpeg" })
      });
    }).then(function (res) {
      // Cloudflare Access answers a signed-out request with a redirect to its login page.
      if (res.type === "opaqueredirect" || res.status === 401 || res.status === 403) {
        URL.revokeObjectURL(preview);
        showSignin();
        return;
      }
      return res.json().catch(function () { return {}; }).then(function (body) {
        if (!res.ok) throw new Error(body.message || "Photo lookup failed (" + res.status + ").");
        setStatus("");
        renderReview(body.items || [], preview);
      });
    }).catch(function (err) {
      if (preview) URL.revokeObjectURL(preview);
      setStatus(err.message || "Photo lookup failed. Try again.", true);
    }).then(function () {
      button.disabled = false;
    });
  });

  // Coming back from sign-in lands on #photo: bring the button into view.
  if (location.hash === "#photo") {
    button.scrollIntoView({ block: "center" });
    setStatus("Signed in. Take or choose a photo.");
  }
})();
