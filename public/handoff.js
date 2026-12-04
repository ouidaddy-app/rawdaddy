/*
 * RAWDaddy → StripDaddy hand-off (see src/lib/handoff.ts).
 *
 * StripDaddy loads this page from RAWDaddy's origin, either as a hidden frame or in a small window
 * it opened. The page says it's ready, waits for StripDaddy to ask, and answers with the photos
 * RAWDaddy left in its IndexedDB — posted only to StripDaddy's own origin — then deletes them.
 * Nothing goes over the network: postMessage stays inside this browser.
 */
(function () {
  "use strict";
  var ALLOWED = ["https://strip.ouidaddy.app"];
  var local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  var allowed = function (origin) {
    if (ALLOWED.indexOf(origin) >= 0) return true;
    // testing on this computer: StripDaddy served from another local port
    try { return local && /^(localhost|127\.0\.0\.1)$/.test(new URL(origin).hostname); } catch (e) { return false; }
  };
  var peer = window.parent !== window ? window.parent : window.opener;
  var popup = peer === window.opener && !!window.opener;
  var MAX_AGE = 30 * 60 * 1000;
  var say = function (text) { var m = document.getElementById("msg"); if (m) m.textContent = text; };

  if (!peer) { say("Open this from RAWDaddy's Send to StripDaddy."); return; }

  function open() {
    return new Promise(function (ok, bad) {
      var r = indexedDB.open("rawdaddy-handoff");
      r.onupgradeneeded = function () { if (!r.result.objectStoreNames.contains("files")) r.result.createObjectStore("files"); };
      r.onsuccess = function () { ok(r.result); };
      r.onerror = function () { bad(r.error); };
    });
  }
  function op(mode, fn) {
    return open().then(function (db) {
      return new Promise(function (ok, bad) {
        if (!db.objectStoreNames.contains("files")) { db.close(); return ok(undefined); }
        var tx = db.transaction("files", mode);
        var req = fn(tx.objectStore("files"));
        tx.oncomplete = function () { db.close(); ok(req && req.result); };
        tx.onerror = function () { db.close(); bad(tx.error); };
      });
    });
  }
  var read = function () { return op("readonly", function (s) { return s.get("batch"); }); };
  var drop = function () { return op("readwrite", function (s) { return s.delete("batch"); }); };

  // RAWDaddy writes the photos as StripDaddy opens, so they may land a moment after this page loads.
  function waitForBatch(tries) {
    return read().then(function (b) {
      if (b && Date.now() - b.at < MAX_AGE && b.files && b.files.length) return b;
      if (tries <= 0) return null;
      return new Promise(function (ok) { setTimeout(ok, 250); }).then(function () { return waitForBatch(tries - 1); });
    });
  }

  var answered = false;
  window.addEventListener("message", function (e) {
    if (e.source !== peer || !allowed(e.origin) || !e.data || typeof e.data !== "object") return;
    var reply = function (msg, transfer) { peer.postMessage(msg, e.origin, transfer || []); };
    if (e.data.type === "rawdaddy:request" && !answered) {
      answered = true;
      // a frame that finds nothing (Safari keeps a frame's storage apart) should say so quickly, so StripDaddy can offer the window instead
      waitForBatch(popup ? 20 : 8)
        .then(function (b) {
          if (!b) { reply({ type: "rawdaddy:none" }); return; }
          return Promise.all(b.files.map(function (f) { return f.blob.arrayBuffer(); })).then(function (bufs) {
            var files = b.files.map(function (f, i) { return { name: f.name, type: f.type, data: bufs[i] }; });
            // one trip only: the copy kept here is deleted before it's handed over
            return drop().catch(function () {}).then(function () {
              reply({ type: "rawdaddy:files", files: files }, bufs);
              say("Done. You can close this window.");
            });
          });
        })
        .catch(function () { reply({ type: "rawdaddy:none" }); });
    } else if (e.data.type === "rawdaddy:got") {
      if (popup) window.close();
    }
  });
  // "ready" carries nothing, so it can go to whoever opened us; the photos only go to an allowed origin
  peer.postMessage({ type: "rawdaddy:ready" }, "*");
})();
