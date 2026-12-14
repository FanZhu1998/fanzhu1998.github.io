/* =============================================================================
   Site chrome: theme toggle, sticky nav, mobile menu, scroll-spy, reveals —
   and the handful of things the page does in answer to the reader: a scroll
   hairline, a timeline that fills as it is read, and the pointer's light on
   the glass tiles. Each of those only writes a custom property or a class;
   what they look like is in the stylesheets.
   ========================================================================== */

(function () {
  "use strict";

  var root = document.documentElement;

  function mq(q) { return !!(window.matchMedia && window.matchMedia(q).matches); }
  var reduceMotion = mq("(prefers-reduced-motion: reduce)");
  var finePointer = mq("(hover: hover) and (pointer: fine)");
  var raf = window.requestAnimationFrame
    ? function (fn) { window.requestAnimationFrame(fn); }
    : function (fn) { setTimeout(fn, 16); };

  /* ---------- Theme ------------------------------------------------------ */

  var STORE = "fz-theme";
  var toggle = document.querySelector("[data-theme-toggle]");

  function defaultTheme() {
    return "dark";
  }

  function activeTheme() {
    return root.getAttribute("data-theme") || defaultTheme();
  }

  function applyTheme(theme) {
    root.setAttribute("data-theme", theme);
    try { localStorage.setItem(STORE, theme); } catch (e) {}
    if (toggle) {
      toggle.setAttribute("aria-label", "Switch to " + (theme === "dark" ? "light" : "dark") + " theme");
      toggle.setAttribute("aria-pressed", String(theme === "light"));
    }
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", theme === "dark" ? "#080e18" : "#f5f8fc");
    document.dispatchEvent(new CustomEvent("themechange", { detail: { theme: theme } }));
  }

  if (toggle) {
    toggle.addEventListener("click", function () {
      var next = activeTheme() === "dark" ? "light" : "dark";

      /* The new theme opens outward from the switch that asked for it. Where
         view transitions are missing, or motion is not wanted, it changes at
         once, as it always did. */
      if (!document.startViewTransition || reduceMotion) { applyTheme(next); return; }

      var r = toggle.getBoundingClientRect();
      var x = r.left + r.width / 2, y = r.top + r.height / 2;
      var dx = Math.max(x, window.innerWidth - x), dy = Math.max(y, window.innerHeight - y);
      root.style.setProperty("--vt-x", x.toFixed(1) + "px");
      root.style.setProperty("--vt-y", y.toFixed(1) + "px");
      root.style.setProperty("--vt-r", Math.ceil(Math.sqrt(dx * dx + dy * dy)) + "px");
      try {
        document.startViewTransition(function () { applyTheme(next); });
      } catch (e) {
        applyTheme(next);
      }
    });
  }

  // Sync the stored choice on load (the inline head script sets it pre-paint).
  applyTheme(activeTheme());

  /* ---------- Sticky nav, scroll hairline, timeline ----------------------- */
  /* One measurement a frame, however many scroll events arrive in it. The nav
     gets --progress, the share of the page above the fold line; the timeline
     gets --tl, how far down it the reader has come, and each role is marked
     as the line reaches it. */

  var nav = document.querySelector(".nav");
  var tl = document.querySelector(".tl");
  var tlItems = tl ? Array.prototype.slice.call(tl.querySelectorAll(".tl__item")) : [];
  var TL_INSET = 11;      // the rule starts 0.7rem inside .tl, top and bottom
  var TL_READ = 0.58;     // the height of the window the line is read at
  var measuring = false;

  function measure() {
    measuring = false;
    var y = window.scrollY || window.pageYOffset || 0;
    var vh = window.innerHeight || root.clientHeight;

    if (nav) {
      nav.classList.toggle("is-stuck", y > 24);
      var max = root.scrollHeight - vh;
      var p = max > 0 ? y / max : 0;
      nav.style.setProperty("--progress", (p < 0 ? 0 : p > 1 ? 1 : p).toFixed(4));
    }

    if (tl) {
      var r = tl.getBoundingClientRect();
      var at = vh * TL_READ;
      var q = (at - r.top - TL_INSET) / Math.max(1, r.height - 2 * TL_INSET);
      q = q < 0 ? 0 : q > 1 ? 1 : q;
      tl.style.setProperty("--tl", q.toFixed(4));
      for (var i = 0; i < tlItems.length; i++) {
        var top = tlItems[i].getBoundingClientRect().top;
        tlItems[i].classList.toggle("is-passed", q > 0 && top + 13 <= at);
      }
    }
  }

  function onScroll() {
    if (measuring) return;
    measuring = true;
    raf(measure);
  }

  if (nav || tl) {
    measure();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
  }

  /* ---------- Mobile menu ------------------------------------------------ */

  var menuBtn = document.querySelector("[data-menu-toggle]");
  var links = document.getElementById("nav-links");

  function closeMenu() {
    if (!links) return;
    links.classList.remove("is-open");
    if (menuBtn) menuBtn.setAttribute("aria-expanded", "false");
  }

  if (menuBtn && links) {
    menuBtn.addEventListener("click", function () {
      var open = links.classList.toggle("is-open");
      menuBtn.setAttribute("aria-expanded", String(open));
    });
    links.addEventListener("click", function (e) {
      if (e.target.tagName === "A") closeMenu();
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") closeMenu();
    });
  }

  /* ---------- Scroll reveal ---------------------------------------------- */

  var revealables = document.querySelectorAll(".reveal");
  if (!("IntersectionObserver" in window)) {
    Array.prototype.forEach.call(revealables, function (el) { el.classList.add("is-in"); });
  } else {
    var revealObs = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        entry.target.classList.add("is-in");
        revealObs.unobserve(entry.target);
      });
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.06 });

    Array.prototype.forEach.call(revealables, function (el, i) {
      el.style.transitionDelay = Math.min(i % 6, 5) * 55 + "ms";
      revealObs.observe(el);
    });
  }

  /* ---------- Scroll spy -------------------------------------------------- */

  var navAnchors = Array.prototype.slice.call(
    document.querySelectorAll('#nav-links a[href^="#"]')
  );
  var sections = navAnchors
    .map(function (a) { return document.querySelector(a.getAttribute("href")); })
    .filter(Boolean);

  if (sections.length && "IntersectionObserver" in window) {
    var spy = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        navAnchors.forEach(function (a) {
          a.setAttribute("aria-current", String(a.getAttribute("href") === "#" + entry.target.id));
        });
      });
    }, { rootMargin: "-45% 0px -50% 0px", threshold: 0 });
    sections.forEach(function (s) { spy.observe(s); });
  }

  /* ---------- Pointer light ------------------------------------------------ */
  /* Where the pointer is on the glass tile it is over, for the pool of light
     under it and the glint on the rim (liquid-glass.css), and where it is over
     the contact section, for the glow behind the heading. A mouse or a
     trackpad only: a finger has no "over". And not where motion is not
     wanted — a light that follows the hand is motion, however slight. */

  if (finePointer && !reduceMotion && document.addEventListener) {
    var lit = null;         // the tile the pointer is on
    var last = null;        // the latest pointer event, read once a frame
    var queued = false;
    var contact = document.getElementById("contact");

    var unlight = function () {
      if (lit) lit.classList.remove("is-lit");
      lit = null;
    };

    var light = function () {
      queued = false;
      var e = last;
      if (!e) return;

      var t = e.target;
      var tile = t && t.closest ? t.closest("[data-glass]") : null;
      if (tile !== lit) {
        unlight();
        lit = tile;
        if (tile) tile.classList.add("is-lit");
      }
      if (tile) {
        // Against the pane, not the tile: a few of the panes are inset.
        var pane = tile.firstElementChild;
        if (!pane || !pane.classList.contains("glass-pane")) pane = tile;
        var r = pane.getBoundingClientRect();
        tile.style.setProperty("--mx", (e.clientX - r.left).toFixed(1) + "px");
        tile.style.setProperty("--my", (e.clientY - r.top).toFixed(1) + "px");
      }

      if (contact) {
        var c = contact.getBoundingClientRect();
        if (e.clientY >= c.top && e.clientY <= c.bottom && c.width > 0 && c.height > 0) {
          // It leans toward the pointer; it does not chase it to the edges.
          var gx = 50 + ((e.clientX - c.left) / c.width * 100 - 50) * 0.7;
          var gy = 40 + ((e.clientY - c.top) / c.height * 100 - 40) * 0.7;
          contact.style.setProperty("--gx", gx.toFixed(1) + "%");
          contact.style.setProperty("--gy", gy.toFixed(1) + "%");
        }
      }
    };

    document.addEventListener("pointermove", function (e) {
      if (e.pointerType === "touch") return;
      last = e;
      if (queued) return;
      queued = true;
      raf(light);
    }, { passive: true });

    root.addEventListener("pointerleave", function () { last = null; unlight(); });
    window.addEventListener("blur", function () { last = null; unlight(); });

    if (contact) {
      contact.addEventListener("pointerleave", function () {
        contact.style.removeProperty("--gx");
        contact.style.removeProperty("--gy");
      });
    }
  }

  /* ---------- Email ------------------------------------------------------- */
  /* Assembled at runtime so the address is not sitting in the HTML source for
     scrapers. Degrades to a visible, human-readable address if JS is off. */

  var USER = "fanzhu1998";
  var HOST = ["gmail", "com"].join(".");

  Array.prototype.forEach.call(document.querySelectorAll("[data-mail]"), function (el) {
    var addr = USER + String.fromCharCode(64) + HOST;
    el.setAttribute("href", "mailto:" + addr);
    var label = el.querySelector("[data-mail-text]");
    if (label) label.textContent = addr;
  });

  /* ---------- Year -------------------------------------------------------- */

  var y = document.getElementById("year");
  if (y) y.textContent = String(new Date().getFullYear());
})();
