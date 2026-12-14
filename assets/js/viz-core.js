/* =============================================================================
   FZViz — the shared harness behind every canvas background on this site.

   A background visualisation only ever needs to answer one question: "draw one
   frame, at this size, in this palette, at time t". Everything around that
   question is the same every time — device-pixel-ratio sizing, reading the
   theme tokens out of CSS and re-reading them when the theme flips, running
   rAF only while the canvas is actually on screen and the tab is visible,
   honouring prefers-reduced-motion, debouncing resize, and following the
   visitor's pointer. That boilerplate lives here once.

   Usage:

     FZViz.mount("frontier", {
       seed:  function (env) { ... },        // optional; first mount + every resize
       frame: function (env) { ... },        // required; draw exactly one frame
       press: function (env, x, y) { ... }   // optional; a click or tap on the chart
     });

   `env` carries ctx, W, H, dpr, t (seconds), dt, frame (count), reduced, a
   `palette` of "r,g,b" triplets keyed by token name, an rgba() helper, a
   `pointer`, an `intro` progress and a `state` object the spec owns. The
   canvas is cleared before every frame, so a spec only ever draws.

   The pointer. The canvases sit underneath the copy and take no pointer
   events of their own, so the harness listens on the section instead and
   hands each spec the pointer in canvas coordinates: env.pointer.x/y (eased),
   .rx/.ry (raw) and .k — an engagement level that eases from 0 to 1 while
   the pointer is over the chart and back to 0 when it leaves or goes still.
   A spec says where it is interactive by setting env.hot to a rectangle each
   frame; the copy's own box is always excluded. Everything a spec does with
   the pointer is multiplied by .k, so nothing ever snaps on or off.

   Adding another background is then: one <canvas id>, one CSS rule, one file
   with seed/frame. Nothing in here needs to change.
   ========================================================================== */

(function (global) {
  "use strict";

  var doc = global.document;

  var reduced = !!(global.matchMedia &&
    global.matchMedia("(prefers-reduced-motion: reduce)").matches) ||
    // Data saver asks for the same thing: one settled frame, no loop.
    !!(global.navigator && global.navigator.connection &&
       global.navigator.connection.saveData);

  /* A coarse primary pointer is a phone or a tablet, which is to say a
     battery. Those paint at ~30fps: the clock below is real time, so the
     animation runs at the same speed on half the frames. */
  var coarse = !!(global.matchMedia &&
    global.matchMedia("(pointer: coarse)").matches);
  var FRAME_MS = coarse ? 30 : 0;

  var INTRO_T = 1.9;      // seconds a chart takes to draw itself in, once seen
  var STILL_MOUSE = 9;    // seconds a resting mouse keeps a chart engaged
  var STILL_TOUCH = 2.8;  // seconds a tap does

  /* Theme tokens worth exposing. Anything here is available to every spec as
     env.palette[name] and env.rgba(name, alpha). */
  var TOKENS = [
    "accent", "accent-2", "accent-hi", "ink", "ink-2", "muted", "page", "surface",
    "bull", "bear"
  ];

  var FALLBACK = {
    "accent": "125,171,221",
    "accent-2": "98,138,184",
    "accent-hi": "167,200,238",
    "ink": "232,238,247",
    "ink-2": "167,184,206",
    "muted": "127,146,169",
    "page": "8,14,24",
    "surface": "13,21,35",
    "bull": "70,191,148",
    "bear": "229,119,108"
  };

  var MONO = '"IBM Plex Mono", ui-monospace, "SF Mono", Menlo, Consolas, monospace';

  function toTriplet(value) {
    var hex = (value || "").trim();
    if (hex.charAt(0) !== "#") return null;
    if (hex.length === 4) {
      hex = "#" + hex[1] + hex[1] + hex[2] + hex[2] + hex[3] + hex[3];
    }
    if (hex.length !== 7) return null;
    var v = parseInt(hex.slice(1), 16);
    if (isNaN(v)) return null;
    return ((v >> 16) & 255) + "," + ((v >> 8) & 255) + "," + (v & 255);
  }

  function readPalette(into) {
    var cs = getComputedStyle(doc.documentElement);
    for (var i = 0; i < TOKENS.length; i++) {
      var name = TOKENS[i];
      var v = toTriplet(cs.getPropertyValue("--" + name));
      into[name] = v || into[name] || FALLBACK[name];
    }
    return into;
  }

  /* Which way round the theme is. A dark accent on a light ground needs more
     alpha to carry the same presence as a light accent on a dark one, so every
     spec gets told rather than each one guessing. */
  function isLight(palette) {
    var p = (palette.page || FALLBACK.page).split(",");
    var lum = (0.2126 * +p[0] + 0.7152 * +p[1] + 0.0722 * +p[2]) / 255;
    return lum > 0.5;
  }

  /* Two "r,g,b" triplets, blended. */
  function mix(a, b, t) {
    var p = a.split(","), q = b.split(",");
    return Math.round(+p[0] + (q[0] - p[0]) * t) + "," +
           Math.round(+p[1] + (q[1] - p[1]) * t) + "," +
           Math.round(+p[2] + (q[2] - p[2]) * t);
  }

  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function smooth(u) { u = clamp01(u); return u * u * (3 - 2 * u); }
  function inside(r, x, y, pad) {
    pad = pad || 0;
    return !!r && x >= r.x - pad && x <= r.x + r.w + pad &&
                  y >= r.y - pad && y <= r.y + r.h + pad;
  }

  /* Layout position of `el` relative to `root`, walking the offsetParent chain.
     Deliberately not getBoundingClientRect: the section head carries .reveal,
     which holds a translateY until it animates in, and a measurement taken
     before that would be off by the transform. offsetTop/offsetLeft are layout
     values and ignore transforms entirely. */
  function rectWithin(el, root) {
    var x = 0, y = 0, n = el;
    while (n && n !== root) {
      x += n.offsetLeft;
      y += n.offsetTop;
      n = n.offsetParent;
    }
    if (!n) return null;
    return { x: x, y: y, w: el.offsetWidth, h: el.offsetHeight };
  }

  /* Erase a soft-edged rectangle out of whatever has been drawn. Used to keep a
     background off the copy: rather than washing the chart out with a scrim and
     hoping, the visualisation is measured against the real text box and simply
     is not there. Composed from a solid core, four edge gradients and four
     corner gradients, which needs no ctx.filter and so works everywhere.

     The regions are laid out not to overlap, because destination-out compounds
     — overlapping fills would cut a visible seam along the edges. */
  function softErase(ctx, r, pad, feather) {
    if (!r) return;

    var x = r.x - pad, y = r.y - pad;
    var w = r.w + pad * 2, h = r.h + pad * 2;
    var f = feather;
    var g;

    ctx.save();
    ctx.globalCompositeOperation = "destination-out";

    ctx.fillStyle = "rgba(0,0,0,1)";
    ctx.fillRect(x, y, w, h);

    g = ctx.createLinearGradient(x, 0, x - f, 0);
    g.addColorStop(0, "rgba(0,0,0,1)"); g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g; ctx.fillRect(x - f, y, f, h);

    g = ctx.createLinearGradient(x + w, 0, x + w + f, 0);
    g.addColorStop(0, "rgba(0,0,0,1)"); g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g; ctx.fillRect(x + w, y, f, h);

    g = ctx.createLinearGradient(0, y, 0, y - f);
    g.addColorStop(0, "rgba(0,0,0,1)"); g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g; ctx.fillRect(x, y - f, w, f);

    g = ctx.createLinearGradient(0, y + h, 0, y + h + f);
    g.addColorStop(0, "rgba(0,0,0,1)"); g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g; ctx.fillRect(x, y + h, w, f);

    corner(ctx, x, y, -1, -1, f);
    corner(ctx, x + w, y, 1, -1, f);
    corner(ctx, x, y + h, -1, 1, f);
    corner(ctx, x + w, y + h, 1, 1, f);

    ctx.restore();
  }

  function corner(ctx, cx, cy, dx, dy, f) {
    var g = ctx.createRadialGradient(cx, cy, 0, cx, cy, f);
    g.addColorStop(0, "rgba(0,0,0,1)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.fillRect(dx < 0 ? cx - f : cx, dy < 0 ? cy - f : cy, f, f);
  }

  /* Dissolve whatever has been drawn across a rectangle: gone entirely at
     (x0, y0), untouched at (x1, y1), eased between. For a chart that would
     otherwise stop dead on the edge of its own box — a curve should leave the
     way it arrives everywhere else on the page, by thinning out. */
  function fade(ctx, x0, y0, x1, y1, x, y, w, h) {
    var g = ctx.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, "rgba(0,0,0,1)");
    g.addColorStop(0.25, "rgba(0,0,0,0.84)");
    g.addColorStop(0.5, "rgba(0,0,0,0.5)");
    g.addColorStop(0.75, "rgba(0,0,0,0.16)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.save();
    ctx.globalCompositeOperation = "destination-out";
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
    ctx.restore();
  }

  /* The four sides of a box at once, each by its own depth; a depth of zero
     leaves that side alone. The usual case: every side that ends on the page
     rather than running off the canvas. */
  function fadeBox(ctx, r, left, top, right, bottom) {
    if (left > 0) fade(ctx, r.x, 0, r.x + left, 0, r.x - 2, r.y - 2, left + 2, r.h + 4);
    if (right > 0) fade(ctx, r.x + r.w, 0, r.x + r.w - right, 0, r.x + r.w - right, r.y - 2, right + 2, r.h + 4);
    if (top > 0) fade(ctx, 0, r.y, 0, r.y + top, r.x - 2, r.y - 2, r.w + 4, top + 2);
    if (bottom > 0) fade(ctx, 0, r.y + r.h, 0, r.y + r.h - bottom, r.x - 2, r.y + r.h - bottom, r.w + 4, bottom + 2);
  }

  /* The box a chart gets when it is a figure rather than a backdrop
     (env.mode === "band"): the whole canvas, inset so nothing ends on the
     canvas edge — there is no fade to dissolve into — and held to the
     chart's own proportion, because a band is wide and short and most charts
     are not. Centred in whatever is left. */
  function bandRect(env, aspect) {
    var m = Math.round(Math.min(env.W, env.H) * 0.06);
    var h = env.H - 2 * m;
    var w = Math.min(env.W - 2 * m, h * aspect);
    return { x: (env.W - w) / 2, y: m, w: w, h: h };
  }

  /* ---------- Light ------------------------------------------------------- */

  /* A soft disc of one colour, drawn once per colour and stamped wherever
     something should glow. Stamping a cached sprite costs a blit; shadowBlur
     on a canvas costs a gaussian per call, which is the difference between
     glow being free and glow being the frame budget. */
  var sprites = {};
  var SPR = 64;

  function sprite(rgb) {
    var c = sprites[rgb];
    if (c) return c;
    c = doc.createElement("canvas");
    c.width = c.height = SPR;
    var g = c.getContext("2d");
    var grad = g.createRadialGradient(SPR / 2, SPR / 2, 0, SPR / 2, SPR / 2, SPR / 2);
    grad.addColorStop(0, "rgba(" + rgb + ",1)");
    grad.addColorStop(0.18, "rgba(" + rgb + ",0.62)");
    grad.addColorStop(0.42, "rgba(" + rgb + ",0.22)");
    grad.addColorStop(0.72, "rgba(" + rgb + ",0.05)");
    grad.addColorStop(1, "rgba(" + rgb + ",0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, SPR, SPR);
    sprites[rgb] = c;
    return c;
  }

  /* ---------- Type -------------------------------------------------------- */

  function setFont(ctx, px, weight) {
    ctx.font = (weight || 500) + " " + px + "px " + MONO;
  }

  /* Canvas text takes tracking as a length, and only in newer engines. Where
     it is missing the labels simply set a little tighter. */
  function setTrack(ctx, px) {
    if ("letterSpacing" in ctx) ctx.letterSpacing = px + "px";
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    if (ctx.roundRect) { ctx.roundRect(x, y, w, h, r); return; }
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  /* The caption a chart carries: what it is, what state it is in, and what the
     visitor can do to it. Three short lines of the same mono the page uses for
     its eyebrows; a dot that breathes beside the first says the thing is live.
     `align` is "left" or "right", (x, y) the baseline of the first line. The
     hint pulses until the visitor has taken it up once, then settles.

     A chart that moves cannot promise to stay out from under its own caption,
     so with `clear` the caption does what the copy does: it measures itself
     and the chart is softly erased there first. */
  function hud(env, x, y, title, detail, hint, align, clear, alpha) {
    var ctx = env.ctx;
    var boost = env.light ? 1.25 : 1;
    var a = smooth((env.intro - 0.35) / 0.5) * (alpha === undefined ? 1 : alpha);
    if (a <= 0.004) return;
    var right = align === "right";
    var lh = 13;
    if (env.reduced) hint = null;   // a still frame has nothing to offer a pointer

    ctx.save();
    ctx.textAlign = right ? "right" : "left";
    ctx.textBaseline = "alphabetic";
    setFont(ctx, 9, 500);
    setTrack(ctx, 1.2);

    // Any of the three lines may be left out; what remains closes up. A
    // caption with no title is just the hint, and carries no dot.
    var tw = title ? ctx.measureText(title).width : 0;
    var dotX = right ? x - tw - 9 : x + 3;
    var tx = right || !title ? x : x + 12;
    var beat = env.reduced ? 0.7 : 0.55 + 0.45 * Math.sin(env.t * 2.6);
    var n = (title ? 1 : 0) + (detail ? 1 : 0) + (hint ? 1 : 0);
    if (!n) { ctx.restore(); return; }

    if (clear) {
      var bw = title ? tw + 14 : 0;
      if (detail) bw = Math.max(bw, ctx.measureText(detail).width + (tx - x));
      if (hint) bw = Math.max(bw, ctx.measureText(hint).width + (tx - x));
      ctx.globalAlpha = a;
      softErase(ctx, { x: right ? x - bw : x, y: y - 9, w: bw, h: 11 + lh * (n - 1) }, 5, 18);
      ctx.globalAlpha = 1;
    }

    var ly = y;
    if (title) {
      ctx.fillStyle = env.rgba("accent-hi", 0.16 * beat * a * boost);
      ctx.beginPath(); ctx.arc(dotX, y - 3, 5, 0, 6.2832); ctx.fill();
      ctx.fillStyle = env.rgba("accent-hi", (0.5 + 0.4 * beat) * a * boost);
      ctx.beginPath(); ctx.arc(dotX, y - 3, 1.8, 0, 6.2832); ctx.fill();

      ctx.fillStyle = env.rgba("accent", 0.78 * a * boost);
      ctx.fillText(title, tx, ly);
      ly += lh;
    }
    if (detail) {
      ctx.fillStyle = env.rgba("muted", 0.66 * a * boost);
      ctx.fillText(detail, tx, ly);
      ly += lh;
    }
    if (hint) {
      var used = env.pointer.used;
      var pulse = used ? 0.42 : 0.56 + 0.22 * Math.sin(env.t * 1.9);
      ctx.fillStyle = env.rgba("accent-hi", pulse * a * boost);
      ctx.fillText(hint, tx, ly);
    }
    setTrack(ctx, 0);
    ctx.restore();
  }

  /* A small plate of text pinned beside a point: the answer to "what is this
     I am pointing at". First line bright, the rest quieter. It flips to the
     other side of its anchor rather than run off the canvas, and `k` fades the
     whole thing, so it eases in with the pointer rather than popping. `opt`
     may ask for it below the point rather than above (`below`), or pin it to
     one side (`left`: true or false) where a chart has something on the
     other.

     On a wide screen the caption beside a chart says its data is simulated
     for as long as the chart is on show. A band's caption is cut to a line
     and has no room for that, so there the plate — which is where the numbers
     are — says so itself. A plate that only names a thing, and puts up no
     number, asks to be left as it is (`plain`). */
  function tip(env, x, y, lines, k, tone, opt) {
    if (!(k > 0.02) || !lines || !lines.length) return;
    var ctx = env.ctx;
    var i, w = 0;
    opt = opt || {};
    var tagged = env.mode === "band" && !opt.plain;
    if (tagged) lines = lines.concat("SIMULATED");

    ctx.save();
    setFont(ctx, 9, 500);
    setTrack(ctx, 0.9);
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    for (i = 0; i < lines.length; i++) {
      var m = ctx.measureText(lines[i]).width;
      if (m > w) w = m;
    }
    var padX = 9, padY = 7, lh = 12.5;
    var bw = Math.ceil(w) + padX * 2;
    var bh = Math.ceil(lines.length * lh) + padY * 2 - 3;
    var bx = x + 14, by = opt.below ? y + 12 : y - bh - 10;
    if (opt.corner) {
      // Not beside a point at all: (x, y) is where the plate's own top corner
      // goes, for a chart too dense to have a plate laid over it.
      bx = opt.corner === "tr" ? x - bw : x;
      by = y;
    } else {
      if (opt.left === true || (opt.left !== false && bx + bw > env.W - 8)) bx = x - 14 - bw;
      if (by < 8) by = y + 14;
    }
    if (bx + bw > env.W - 8) bx = env.W - 8 - bw;
    if (bx < 8) bx = 8;
    if (by < 4) by = 4;
    if (by + bh > env.H - 8) by = env.H - 8 - bh;

    roundRect(ctx, bx, by, bw, bh, 5);
    ctx.fillStyle = env.rgba(env.light ? "surface" : "page", 0.9 * k);
    ctx.fill();
    ctx.strokeStyle = env.rgba(tone || "accent", 0.45 * k);
    ctx.lineWidth = 1;
    ctx.stroke();

    for (i = 0; i < lines.length; i++) {
      ctx.fillStyle = i === 0
        ? env.rgba("ink", 0.96 * k)
        : tagged && i === lines.length - 1
          ? env.rgba("muted", (env.light ? 1 : 0.9) * k)
          : env.rgba("ink-2", 0.82 * k);
      ctx.fillText(lines[i], bx + padX, by + padY + 8 + i * lh);
    }
    setTrack(ctx, 0);
    ctx.restore();
  }

  /* ---------- Mount ------------------------------------------------------- */

  function mount(id, spec) {
    var canvas = doc.getElementById(id);
    if (!canvas || !canvas.getContext || !spec || typeof spec.frame !== "function") {
      return null;
    }

    var ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return null;

    var host = canvas.parentNode;

    var P = {
      x: -1e4, y: -1e4,      // where the pointer is, eased, in canvas pixels
      rx: -1e4, ry: -1e4,    // where it actually is
      cx: 0, cy: 0,          // …and in client pixels, for re-reading after a scroll
      here: false,           // over this chart's section at all
      hot: false,            // over the part of the chart that responds
      k: 0,                  // engagement, eased 0..1
      still: 1e9,            // seconds since it last moved
      touch: false,
      met: false,            // the visitor has pointed at this chart at least once
      used: false,           // …and pressed it
      downX: 0, downY: 0
    };

    var env = {
      ctx: ctx,
      canvas: canvas,
      host: host,
      W: 0,
      H: 0,
      dpr: 1,
      t: 0,
      dt: 1 / 60,
      frame: 0,
      reduced: reduced,
      coarse: coarse,
      light: false,
      /* "backdrop": the canvas runs behind the section and the chart sits in
         the clear band beside the copy. "band": the canvas is a figure laid in
         flow above the copy and the chart has all of it. The stylesheet
         decides, through --viz-mode on the canvas, so the breakpoint lives in
         one place and a spec never needs to know what it is. */
      mode: "backdrop",
      keepOut: null,     // the copy this background must stay clear of
      hot: null,         // where the chart answers the pointer; the spec sets it
      cold: null,        // boxes that never do, for copy the harness did not measure
      intro: reduced ? 1 : 0,   // 0..1 over the first couple of seconds the chart is properly in view
      pointer: P,
      palette: {},
      state: {},
      rgba: function (name, alpha) {
        var rgb = env.palette[name] || FALLBACK[name] || name;
        return "rgba(" + rgb + "," + (alpha < 0 ? 0 : alpha > 1 ? 1 : alpha).toFixed(3) + ")";
      },
      /* Light adds on a dark ground and does not on a light one: overlapping
         strokes brighten each other in the dark theme, which is what makes a
         dense patch of lines read as glowing rather than as grey. */
      add: function () { ctx.globalCompositeOperation = env.light ? "source-over" : "lighter"; },
      norm: function () { ctx.globalCompositeOperation = "source-over"; },
      /* Stamp a soft disc. `tone` is a token name or a raw "r,g,b". */
      glow: function (tone, x, y, r, alpha) {
        if (!(alpha > 0.004) || !(r > 0.5)) return;
        var rgb = env.palette[tone] || FALLBACK[tone] || tone;
        ctx.globalAlpha = alpha > 1 ? 1 : alpha;
        ctx.drawImage(sprite(rgb), x - r, y - r, r * 2, r * 2);
        ctx.globalAlpha = 1;
      }
    };

    function refreshPalette() {
      readPalette(env.palette);
      env.light = isLight(env.palette);
    }

    refreshPalette();

    var running = false;
    var rafId = null;
    var onScreen = true;
    var seen = reduced;       // the chart has been properly in view at least once
    var seenAt = 0;

    /* Where the copy sits, in canvas coordinates. Measured rather than guessed
       at in percentages, so it follows the text however it reflows. */
    function measureKeepOut() {
      // A figure sits above the copy, not beside it: nothing to stay clear of.
      // (The measurement would also be off by the section's top padding, since
      // an in-flow canvas no longer shares the section's origin.)
      if (env.mode === "band") { env.keepOut = null; return; }
      var head = host && host.querySelector(spec.keepOut || ".section__head");
      var k = head ? rectWithin(head, host) : null;
      /* Relative to the canvas, not to its parent. A section's canvas starts at
         the section's origin and the correction is zero; an inner chart sits at
         its static position partway down .wrap, and its origin is not. */
      var c = k ? rectWithin(canvas, host) : null;
      if (k && c) { k.x -= c.x; k.y -= c.y; }
      env.keepOut = k;
    }

    function readMode() {
      var m = getComputedStyle(canvas).getPropertyValue("--viz-mode");
      return (m || "").trim() === "band" ? "band" : "backdrop";
    }

    function paint() {
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
      ctx.clearRect(0, 0, env.W, env.H);
      spec.frame(env);
    }

    function resize(force) {
      var rect = canvas.getBoundingClientRect();
      // Not laid out at all — the print stylesheet hides every canvas, for one.
      // There is no size to take, and the one it has is right for when it is back.
      if (!force && !rect.width && !rect.height) return;
      var w = Math.max(Math.round(rect.width), 1);
      var h = Math.max(Math.round(rect.height), 1);
      var d = Math.min(global.devicePixelRatio || 1, 2);
      var m = readMode();

      // Mobile browsers fire resize when the URL bar hides; re-seeding on that
      // would restart the visualisation mid-scroll for no reason.
      if (!force && w === env.W && h === env.H && d === env.dpr && m === env.mode) return;

      env.W = w;
      env.H = h;
      env.dpr = d;
      env.mode = m;
      canvas.width = Math.round(w * d);
      canvas.height = Math.round(h * d);
      ctx.setTransform(d, 0, 0, d, 0, 0);

      measureKeepOut();

      if (typeof spec.seed === "function") spec.seed(env);
      paint();
    }

    /* ---------- Pointer --------------------------------------------------- */

    function locate(e) {
      var r = canvas.getBoundingClientRect();
      P.cx = e.clientX; P.cy = e.clientY;
      P.rx = e.clientX - r.left;
      P.ry = e.clientY - r.top;
      P.touch = e.pointerType === "touch";
      P.here = true;
      P.still = 0;
      // Arriving, not travelling: start where the pointer is rather than
      // sweeping in from wherever it was last seen.
      if (P.k < 0.02) { P.x = P.rx; P.y = P.ry; }
    }

    function isHot() {
      if (!P.here) return false;
      if (P.rx < 0 || P.ry < 0 || P.rx > env.W || P.ry > env.H) return false;
      if (!inside(env.hot, P.rx, P.ry)) return false;
      if (inside(env.keepOut, P.rx, P.ry, 6)) return false;
      var cold = env.cold;
      if (cold) {
        for (var i = 0; i < cold.length; i++) {
          if (inside(cold[i], P.rx, P.ry, 10)) return false;
        }
      }
      return true;
    }

    function tickPointer(dt) {
      if (reduced) return;
      if (P.here && !P.touch) {
        // The page may have scrolled under a pointer that has not moved.
        var r = canvas.getBoundingClientRect();
        P.rx = P.cx - r.left;
        P.ry = P.cy - r.top;
      }
      P.still += dt;
      if (P.touch && P.still > STILL_TOUCH) P.here = false;

      var hot = isHot();
      if (hot !== P.hot) {
        P.hot = hot;
        if (host && host.classList) host.classList.toggle("is-viz-hot", hot);
      }
      var want = hot && P.still < (P.touch ? STILL_TOUCH : STILL_MOUSE) ? 1 : 0;
      P.k += (want - P.k) * (1 - Math.exp(-dt * (want ? 9 : 3.5)));
      if (P.k < 0.002) P.k = 0;
      if (P.k > 0.6) P.met = true;
      var e = 1 - Math.exp(-dt * 18);
      P.x += (P.rx - P.x) * e;
      P.y += (P.ry - P.y) * e;
    }

    if (host && host.addEventListener && !reduced && global.PointerEvent) {
      host.addEventListener("pointermove", locate, { passive: true });
      host.addEventListener("pointerdown", function (e) {
        locate(e);
        P.downX = e.clientX; P.downY = e.clientY;
      }, { passive: true });
      host.addEventListener("pointerleave", function (e) {
        // A lifted finger "leaves"; let the tap linger instead of vanishing.
        if (e.pointerType !== "touch") P.here = false;
      }, { passive: true });
      host.addEventListener("pointercancel", function () { P.here = false; }, { passive: true });

      if (typeof spec.press === "function") {
        host.addEventListener("click", function (e) {
          if (e.button) return;
          var tgt = e.target;
          if (tgt && tgt.closest &&
              tgt.closest("a,button,summary,input,select,textarea,label,[contenteditable]")) return;
          // A drag that ended here was a text selection, not a press.
          var dx = e.clientX - P.downX, dy = e.clientY - P.downY;
          if (dx * dx + dy * dy > 64) return;
          var sel = global.getSelection && global.getSelection();
          if (sel && !sel.isCollapsed) return;
          locate(e);
          if (!isHot()) return;
          P.used = true;
          spec.press(env, P.rx, P.ry);
          if (!running) paint();
        });
      }
    }

    /* Real elapsed seconds, not frame counts, so a 120Hz display does not run
       the animation at double speed and a slow one does not crawl. The clamp
       stops a backgrounded tab from jumping the clock when it resumes. */
    var last = 0;

    function loop(now) {
      if (!running) return;
      rafId = global.requestAnimationFrame(loop);
      // The frame cap skips the paint but not the clock: `last` stays put, so
      // the time still accrues to the next frame that does paint.
      if (FRAME_MS && now - last < FRAME_MS) return;
      var dt = (now - last) / 1000;
      last = now;
      if (!(dt > 0)) dt = 1 / 60;
      if (dt > 0.05) dt = 0.05;
      env.t += dt;
      env.dt = dt;
      env.frame++;
      if (seen) env.intro = clamp01((env.t - seenAt) / INTRO_T);
      tickPointer(dt);
      paint();
    }

    function start() {
      if (running || reduced || !onScreen || doc.hidden) return;
      running = true;
      last = (global.performance && global.performance.now) ? performance.now() : Date.now();
      rafId = global.requestAnimationFrame(loop);
    }

    function stop() {
      running = false;
      if (rafId) global.cancelAnimationFrame(rafId);
      rafId = null;
    }

    if ("IntersectionObserver" in global) {
      new IntersectionObserver(function (entries) {
        onScreen = entries[0].isIntersecting;
        onScreen ? start() : stop();
      }, { threshold: 0 }).observe(canvas);

      /* The intro waits until the top of the chart is a quarter of the way up
         the window. Starting it the moment one pixel shows would spend it
         below the fold, where nobody is looking yet. */
      if (!reduced) {
        var seenObs = new IntersectionObserver(function (entries) {
          if (!entries[0].isIntersecting) return;
          seen = true;
          seenAt = env.t;
          seenObs.disconnect();
        }, { rootMargin: "0px 0px -24% 0px", threshold: 0 });
        seenObs.observe(host || canvas);
      }
    } else {
      seen = true;
    }

    doc.addEventListener("visibilitychange", function () {
      doc.hidden ? stop() : start();
    });

    /* A backdrop canvas is as tall as its section, and a section is as tall as
       its text. That moves with the window — and also when the web font swaps
       in after the first measurement and the copy wraps differently, which no
       window event reports. A canvas left at its old size is stretched to the
       new box by the browser: soft type, and a pointer that is a few pixels
       off what it seems to be on. So the box itself is watched where that is
       possible, and the window where it is not. Either way the change is
       debounced, and a box that has not changed is left alone. */
    var rt;
    function resized() {
      clearTimeout(rt);
      rt = setTimeout(function () { resize(false); }, 150);
    }
    global.addEventListener("resize", resized);
    if ("ResizeObserver" in global) new global.ResizeObserver(resized).observe(canvas);

    // main.js dispatches this on the theme toggle.
    doc.addEventListener("themechange", function () {
      refreshPalette();
      if (!running) paint();
    });

    /* Text measured in ch units moves when the web font swaps in, and the
       charts position themselves against that measurement. Re-take it once the
       fonts have settled, or the keep-out can be left describing the fallback
       font's layout rather than the real one. */
    if (doc.fonts && doc.fonts.ready && doc.fonts.ready.then) {
      doc.fonts.ready.then(function () {
        measureKeepOut();
        if (typeof spec.settle === "function") spec.settle(env);
        if (!running) paint();
      })["catch"](function () {});
    }

    resize(true);
    start();

    return { start: start, stop: stop, env: env };
  }

  global.FZViz = {
    mount: mount, reduced: reduced, coarse: coarse,
    softErase: softErase, fade: fade, fadeBox: fadeBox,
    bandRect: bandRect, rectWithin: rectWithin,
    mix: mix, smooth: smooth, clamp01: clamp01, inside: inside,
    hud: hud, tip: tip, setFont: setFont, setTrack: setTrack, roundRect: roundRect,
    /* What to call the gesture in a hint: fingers tap, mice click. */
    verb: coarse ? "TAP" : "CLICK",
    /* The hint a chart shows: what pointing at it does, until the visitor has
       tried that, and then what pressing it does. One thing at a time — and a
       finger cannot hover, so a touch screen goes straight to the second. */
    hint: function (env, hover, press) {
      var verb = coarse ? "TAP" : "CLICK";
      if (coarse || env.pointer.met || !hover) {
        // "% A SPLIT TO RE-FIT IT" puts the verb where the sentence wants it.
        return press.indexOf("%") >= 0 ? press.replace("%", verb) : verb + " TO " + press;
      }
      return "HOVER TO " + hover;
    }
  };
})(window);
