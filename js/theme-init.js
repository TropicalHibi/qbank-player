// Classic (non-module) script loaded in <head> so the saved theme and text size apply before
// first paint, without the page jumping.
//  - Theme: follows prefers-color-scheme unless the user picked one with the toggle (`qbp:theme`).
//  - Text size: one of SIZES (percent), saved as `textSize` in `qbp:prefs`. It sets the root
//    font-size as a percentage, so it scales the browser's own font-size setting instead of
//    replacing it. With storage blocked it falls back to 100% on every load.
// Browser zoom (Ctrl/Cmd + +/−) is left alone.
(function () {
  var KEY = 'qbp:theme';
  var PREFS_KEY = 'qbp:prefs';
  var SIZES = [90, 100, 112, 125, 140];
  var DEFAULT_SIZE = 100;
  var root = document.documentElement;
  try {
    var saved = JSON.parse(localStorage.getItem(KEY));
    if (saved === 'light' || saved === 'dark') root.setAttribute('data-theme', saved);
  } catch (e) {
    /* storage blocked: follow system */
  }

  /* ---------- text size ---------- */

  function readPrefs() {
    try {
      var p = JSON.parse(localStorage.getItem(PREFS_KEY));
      return p && typeof p === 'object' && !Array.isArray(p) ? p : {};
    } catch (e) {
      return {};
    }
  }

  function validSize(v) {
    return SIZES.indexOf(v) === -1 ? DEFAULT_SIZE : v;
  }

  function applySize(v) {
    if (v === DEFAULT_SIZE) root.style.removeProperty('font-size');
    else root.style.fontSize = v + '%';
    root.setAttribute('data-text-size', String(v));
  }

  function saveSize(v) {
    try {
      var p = readPrefs();
      p.textSize = v;
      localStorage.setItem(PREFS_KEY, JSON.stringify(p));
    } catch (e) {
      /* storage blocked: keep it for this page only */
    }
  }

  var size = validSize(readPrefs().textSize);
  applySize(size);

  var sizeUi = null; // { group, smaller, larger, status } once the header exists

  function updateSizeUi(announce) {
    if (!sizeUi) return;
    var label = 'Text size ' + size + '%';
    sizeUi.group.setAttribute('aria-label', label);
    var i = SIZES.indexOf(size);
    sizeUi.smaller.setAttribute('aria-disabled', i <= 0 ? 'true' : 'false');
    sizeUi.larger.setAttribute('aria-disabled', i >= SIZES.length - 1 ? 'true' : 'false');
    sizeUi.smaller.title = 'Smaller text (now ' + size + '%)';
    sizeUi.larger.title = 'Larger text (now ' + size + '%)';
    if (announce && sizeUi.status) sizeUi.status.textContent = label;
  }

  function stepSize(dir) {
    var i = SIZES.indexOf(size) + dir;
    if (i < 0 || i >= SIZES.length) return;
    size = SIZES[i];
    applySize(size);
    saveSize(size);
    updateSizeUi(true);
  }

  // Used by app.js after a backup restore (this script only reads storage at page load).
  window.qbpTextSize = {
    SIZES: SIZES.slice(),
    refresh: function () {
      size = validSize(readPrefs().textSize);
      applySize(size);
      updateSizeUi(false);
    },
  };

  /* ---------- theme ---------- */

  function effective() {
    var t = root.getAttribute('data-theme');
    if (t) return t;
    return window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }

  document.addEventListener('DOMContentLoaded', function () {
    var group = document.getElementById('text-size');
    var smaller = document.getElementById('text-smaller');
    var larger = document.getElementById('text-larger');
    if (group && smaller && larger) {
      sizeUi = { group: group, smaller: smaller, larger: larger, status: document.getElementById('text-size-status') };
      smaller.addEventListener('click', function () {
        stepSize(-1);
      });
      larger.addEventListener('click', function () {
        stepSize(1);
      });
      updateSizeUi(false);
    }

    var btn = document.getElementById('theme-toggle');
    if (!btn) return;
    function label() {
      var dark = effective() === 'dark';
      btn.textContent = dark ? '☀︎' : '☾';
      var text = dark ? 'Switch to light theme' : 'Switch to dark theme';
      btn.setAttribute('aria-label', text);
      btn.title = text;
    }
    btn.addEventListener('click', function () {
      var next = effective() === 'dark' ? 'light' : 'dark';
      root.setAttribute('data-theme', next);
      try {
        localStorage.setItem(KEY, JSON.stringify(next));
      } catch (e) {
        /* ignore */
      }
      label();
    });
    if (window.matchMedia) {
      var mq = matchMedia('(prefers-color-scheme: dark)');
      if (mq.addEventListener) mq.addEventListener('change', label);
    }
    label();
  });
})();
