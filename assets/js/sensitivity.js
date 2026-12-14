/* =============================================================================
   Experience-section background: a live delta-gamma sensitivity spider.

   This is the shape of the daily Rates/FX sensitivity run. One curve per leg,
   every one of them pinned through the origin, because a sensitivity ladder
   is a *change* in PnL against a *shock* — at zero shock nothing has moved,
   so every leg crosses there. That pinch at the origin with the curves
   fanning out either side is what makes it a spider.

     PnL_f(s) = delta_f . s  +  1/2 gamma_f . s^2  +  1/6 speed_f . s^3

   The first two terms are the delta-gamma approximation the risk engine
   actually reports. The cubic is a deliberate third order addition: a pure
   quadratic is perfectly symmetric about its vertex, and real revaluation
   ladders never are, because gamma itself moves as the shock gets larger.

   Three legs, each a deliberate archetype rather than a random draw, because
   three curves that each say something beat a dozen that blur together:

     STRADDLE   delta ~ 0, gamma strongly positive. The U of a well hedged book
                — flat through the middle, gaining in both wings. The shape
                everyone pictures when they hear "long convexity".

     CUBIC      delta and gamma both ~ 0, third order dominant, so PnL runs as
                s^3: down in one wing, up in the other, flat across the middle.
                That is a book whose convexity changes sign across the shock
                range, which is what asymmetric hedges and barriers do.

     STRUCTURED the complicated one. A delta-gamma base plus three smoothed
                digital terms at drifting strikes, so the ladder picks up
                plateaus and changes of curvature where optionality kicks in.
                Real books with strikes scattered across the range look like
                this, and nothing lower order reproduces it.

   Each leg carries its own tone from the site's accent ramp, which happens to
   have exactly three steps — so the legs are told apart by shade rather than by
   a legend, and the ramp reads as a ramp in both themes.

   A hedge dial drifts slowly from well hedged toward directional and back. It
   moves the structured leg's directional component, which is the honest place
   for it — hedging changes directional exposure, not the convexity you were
   sold. A marker sweeps the shock axis and drops a dot where it cuts each
   curve, the way you would read a ladder off at a given shock.

   What the reading is for. The leg in focus — whichever is moving most at the
   marker, or whichever the visitor points at — is washed toward the zero line,
   in the accent where it gains and in the loss colour where it gives it back,
   and it carries a dashed second curve: its own delta and gamma, measured at
   the origin, and nothing else. That is the delta-gamma approximation of the
   very same leg. Where the dashes leave the solid line the approximation has
   stopped being the book, and the gap between them at the marker is drawn in
   the loss colour, because that gap is the number a risk run gets wrong. The
   straddle barely has one. The cubic leg is nothing but.

   Moving the market. A click moves the market to the shock under it. A
   ladder is always read from where the market is now, so every leg is
   re-based: PnL(s) becomes PnL(s + m) - PnL(m), the three readings at the
   marker fall into the new origin, and each leg's new delta is whatever its
   slope used to be out there — which is the whole reason gamma matters. The
   market then drifts back over a few seconds and the ladder with it.

   Cost: three polynomials over seventy-odd samples, plus a handful of tanh
   calls for the structured leg. A few thousand flops a frame, so unlike the
   frontier's scatter there is nothing here worth caching.
   ========================================================================== */

(function () {
  "use strict";

  var V = window.FZViz;
  if (!V) return;

  /* ---------- Tunables ---------------------------------------------------- */

  var NF = 3;          // legs: straddle, cubic, structured
  var CPX = 2;         // index of the structured leg
  var SAMP = 72;       // samples along the shock axis
  var QS = 40;         // …and along a delta-gamma approximation
  var SWEEP = 0.055;   // cycles/sec of the shock marker
  var BP = 100;        // shock axis runs +/- this many basis points
  var REACH = 0.75;    // how far a click may move the market, in shock units
  var HOLD = 5.5;      // seconds a moved market takes to drift most of the way back
  var CAP = 1.5;       // PnL half-range the frame will stretch to, and no further

  var NAME = ["STRADDLE", "CUBIC", "STRUCTURED"];
  var KIND = ["LONG GAMMA", "GAMMA CHANGES SIGN", "DIGITAL STRIKES"];

  /* One tone of the accent ramp per leg. The ramp runs light-to-dim in the dark
     theme and dark-to-light in the light one, so it reads as an ordered ramp
     either way; the alphas lift the dimmer end so all three carry equally. */
  var TONE = ["accent-hi", "accent", "accent-2"];
  var ALPHA = [0.66, 0.70, 0.78];

  /* ---------- State ------------------------------------------------------- */

  var ph = [];                              // fixed phases, one bag per leg
  var co = [];                              // {d,g,v} for this frame
  var opt = [];                             // smoothed digitals on the structured leg
  var optZero = 0;                          // their value at s = 0, so it stays pinned
  var curve = new Float64Array(NF * SAMP);

  // Where the market has been moved to, in shock units, and each leg's PnL
  // there — the level every curve is re-based against.
  var base = 0, baseTo = 0, baseK = 0;
  var ref = new Float64Array(NF);

  // Each leg's delta and gamma at the origin it is currently drawn from.
  var ad = new Float64Array(NF), ag = new Float64Array(NF);

  var foc = new Float64Array(NF);           // how much each leg is in focus, eased
  var lead = 0, focReady = false;
  var mark = 0, markReady = false;          // the marker's shock, eased

  // What a click leaves behind: the ladder as it stood, and the reading taken.
  var ghost = { v: new Float64Array(NF * SAMP), age: 1e9 };
  var hit = { s: 0, age: 1e9 };

  // PnL half-range on show, eased. Target and current are separate and the
  // easing runs every frame — easing on a slower cadence makes the whole frame
  // step rather than move, which reads as a wobble.
  var span = 1, spanT = 1, ready = false;

  function rnd(lo, hi) { return lo + Math.random() * (hi - lo); }
  function osc(t, a, w, p) { return a * Math.sin(t * w + p); }
  function signed(n) { return (n > 0 ? "+" : n < 0 ? "−" : "") + Math.abs(n); }

  /* ---------- Geometry ---------------------------------------------------- */

  /* The sheet fans out from behind the tail of the section head, mirroring the
     frontier in the section above: the box runs past the top and right of the
     canvas so the curves bleed off those edges rather than ending on hard cuts,
     and the origin — the pinch every curve passes through — sits in the clear
     air to the right of the copy where it can be seen.

     The right wing carries the chart, since the left one runs back behind the
     copy, so the box only just overruns the right edge — push it much further
     and the wing extremes, which is where the convexity actually shows, end up
     off canvas and all that is left on screen is the flat middle. */
  function plotRect(env) {
    // On a narrow screen the sheet is a figure above the copy, not a backdrop
    // beside it. The harness says which and hands over the box; the spider is
    // wider than it is tall, so it may take most of the band.
    if (env.mode === "band") return V.bandRect(env, 1.7);
    var W = env.W, H = env.H;
    if (W < 760 || H < 260) return null;
    /* Placed against the harness's measurement of the real text box rather than
       a fraction eyeballed at one width, so it holds wherever the copy reflows.
       The origin — the pinch every leg passes through — sits partway into the
       clear air past the copy; the left wing runs back and dissolves into the
       text edge, the right one bleeds off the canvas. */
    var k = env.keepOut;
    var edge = k ? k.x + k.w : W * 0.64;
    var cx = edge + (W - edge) * 0.50;
    var half = Math.min(cx - edge + 64, W * 1.06 - cx);
    if (half < 140) return null;
    var x = cx - half;
    var w = half * 2;
    /* Lifted slightly, because the section fades the chart out before the
       timeline starts and the deepest part of the short-gamma leg is exactly
       what would otherwise dissolve into it. */
    var y = H * -0.02;
    return { x: x, y: y, w: w, h: Math.min(H * 0.32, w / 1.45) };
  }

  /* ---------- Seed -------------------------------------------------------- */

  function seed() {
    ph = [];
    co = [];
    for (var i = 0; i < NF; i++) {
      ph.push({
        a: rnd(0, 6.283), b: rnd(0, 6.283), c: rnd(0, 6.283),
        wa: rnd(0.038, 0.075), wb: rnd(0.031, 0.062), wc: rnd(0.044, 0.081)
      });
      co.push({ d: 0, g: 0, v: 0 });
    }

    // Three smoothed digitals for the structured leg: fixed sign and width,
    // strikes that drift across the shock range so the kinks migrate.
    opt = [];
    for (var j = 0; j < 3; j++) {
      opt.push({
        amp: rnd(0.16, 0.30) * (j === 1 ? -1 : 1),
        k0: -0.45 + j * 0.45,
        kA: rnd(0.14, 0.26), kW: rnd(0.035, 0.07), kP: rnd(0, 6.283),
        wid: rnd(0.10, 0.20),
        k: 0
      });
    }
    ready = false;
    focReady = false;
    markReady = false;
    base = 0; baseTo = 0; baseK = 0;
    ghost.age = 1e9;
    hit.age = 1e9;
  }

  /* ---------- Per-frame model --------------------------------------------- */

  function coeffs(t) {
    /* The hedge dial. Near 1 the book is hedged and directional exposure is
       squeezed out; near 0 it comes back. Two incommensurate sines so it never
       loops visibly. */
    var hedge = 0.52 + 0.40 * Math.sin(t * 0.037) + 0.15 * Math.sin(t * 0.019 + 2.1);
    if (hedge < 0.04) hedge = 0.04;
    if (hedge > 0.99) hedge = 0.99;
    var open = 0.10 + 0.90 * (1 - hedge);

    var p;

    // 0 — STRADDLE. Delta held near zero so it stays a U whatever the dial
    // does; only the convexity breathes. Never exactly delta neutral, because
    // nothing ever is.
    p = ph[0];
    co[0].d = osc(t, 0.07, p.wa, p.a);
    co[0].g = 1.12 + osc(t, 0.26, p.wb, p.b);
    co[0].v = osc(t, 0.12, p.wc, p.c);

    // 1 — CUBIC. Delta and gamma near zero, third order dominant, so the leg
    // runs as s^3: flat across the middle, opposite signs in the two wings.
    p = ph[1];
    co[1].d = osc(t, 0.06, p.wa, p.a);
    co[1].g = osc(t, 0.10, p.wb, p.b);
    co[1].v = 3.5 + osc(t, 0.85, p.wc, p.c);

    // 2 — STRUCTURED. A modest base; the character comes from the digitals.
    // Its directional component is what the hedge dial actually moves.
    p = ph[2];
    co[2].d = (0.30 + osc(t, 0.26, p.wa, p.a)) * open;
    co[2].g = -0.30 + osc(t, 0.34, p.wb, p.b);
    co[2].v = osc(t, 1.10, p.wc, p.c);
    for (var j = 0; j < 3; j++) {
      var o = opt[j];
      o.k = o.k0 + osc(t, o.kA, o.kW, o.kP);
    }
    optZero = digitals(0);
  }

  function digitals(s) {
    var v = 0;
    for (var j = 0; j < 3; j++) {
      var o = opt[j];
      v += o.amp * Math.tanh((s - o.k) / o.wid);
    }
    return v;
  }

  /* PnL of one leg at an arbitrary shock, from where the market started. The
     structured leg has its digitals re-based to zero so every curve still
     passes through the origin. */
  function raw(i, s) {
    var c = co[i];
    var v = c.d * s + 0.5 * c.g * s * s + c.v * s * s * s / 6;
    if (i === CPX) v += digitals(s) - optZero;
    return v;
  }

  /* …and from where the market is now, which is the only place a ladder is
     ever read from. With the market unmoved the two are the same thing. */
  function pnlAt(i, s) { return raw(i, s + base) - ref[i]; }

  // The same leg, as its delta and gamma alone would have it.
  function approxAt(i, s) { return ad[i] * s + 0.5 * ag[i] * s * s; }

  function build(t, dt) {
    coeffs(t);

    // A moved market arrives in a fraction of a second and drifts back slowly.
    baseK *= Math.exp(-dt / HOLD);
    base += (baseTo * baseK - base) * (1 - Math.exp(-dt * 6.5));
    if (baseK < 0.004 && base > -0.002 && base < 0.002) { base = 0; baseK = 0; }

    var i, k, peak = 1e-6;

    /* Delta and gamma by central differences at the origin. Measured rather
       than read off the coefficients, because the structured leg's digitals
       contribute to both and a re-based leg's are different again. */
    var h = 0.03;
    for (i = 0; i < NF; i++) {
      ref[i] = raw(i, base);
      var up = pnlAt(i, h), dn = pnlAt(i, -h);
      ad[i] = (up - dn) / (2 * h);
      ag[i] = (up + dn) / (h * h);
    }

    for (k = 0; k < SAMP; k++) {
      var s = -1 + 2 * k / (SAMP - 1);
      for (i = 0; i < NF; i++) {
        var v = pnlAt(i, s);
        curve[i * SAMP + k] = v;
        var a = v < 0 ? -v : v;
        if (a > peak) peak = a;
      }
    }

    /* A moved market can put a wing several times further out than it was.
       The frame follows only so far; past that the wing leaves through the
       top, which is where the box already bleeds off the canvas. */
    spanT = Math.min(peak * 1.10, CAP);
    if (!ready) { span = spanT; ready = true; }
    span += (spanT - span) * (1 - Math.exp(-dt * 1.8));
  }

  /* ---------- Draw -------------------------------------------------------- */

  function draw(env, R) {
    var ctx = env.ctx;
    var P = env.pointer;
    // Deep navy on white needs more alpha than pale blue on near-black.
    var boost = env.light ? 1.4 : 1;

    var cx = R.x + R.w / 2;                 // shock = 0
    var cy = R.y + R.h / 2;                 // PnL = 0
    var sx = R.w / 2;                       // per unit shock
    var sy = (R.h / 2) / Math.max(span, 1e-9);

    function X(s) { return cx + s * sx; }
    function Y(v) { return cy - v * sy; }

    var i, k, s, g;

    /* The intro: the axes and the legs both run outward from the origin, since
       the origin is the one point the whole chart is about. */
    var grow = V.smooth(env.intro / 0.8);
    var live = V.smooth((env.intro - 0.55) / 0.45);
    var gx0 = X(-grow), gw = 2 * grow * sx;

    /* --- where the ladder is being read ----------------------------------- */
    /* The marker sweeps the axis on its own, or sits at whatever shock the
       visitor is pointing at. It eases between the two, so taking it and
       letting it go are both smooth. A still frame gets a shock worth
       reading rather than the origin, where every leg says zero. */
    var auto = env.reduced ? 0.62 : Math.sin(env.t * SWEEP * 6.2832);
    var want = auto;
    if (P.k > 0) {
      var sp = (P.x - cx) / sx;
      sp = sp < -1 ? -1 : sp > 1 ? 1 : sp;
      want = auto + (sp - auto) * P.k;
    }
    if (!markReady || env.reduced) { mark = want; markReady = true; }
    mark += (want - mark) * (1 - Math.exp(-env.dt * 22));
    var shock = mark;
    var mx = X(shock);

    /* The leg in focus: the one moving most at this shock — the one that would
       get asked about first — unless the visitor is pointing at another. The
       lead only changes hands when it is clearly lost, or the three would
       squabble over it every time the marker crosses the origin. */
    var top = 0, topV = -1;
    for (i = 0; i < NF; i++) {
      var av = Math.abs(pnlAt(i, shock));
      if (av > topV) { topV = av; top = i; }
    }
    if (topV > Math.abs(pnlAt(lead, shock)) * 1.18 + 0.012) lead = top;
    var pick = lead;
    if (P.k > 0.05) {
      var reach = 64;
      for (i = 0; i < NF; i++) {
        var gap = Math.abs(Y(pnlAt(i, shock)) - P.y);
        if (gap < reach) { reach = gap; pick = i; }
      }
    }
    var fe = (!focReady || env.reduced) ? 1 : 1 - Math.exp(-env.dt * 7);
    focReady = true;
    for (i = 0; i < NF; i++) foc[i] += ((i === pick ? 1 : 0) - foc[i]) * fe;

    ctx.save();
    ctx.beginPath();
    ctx.rect(R.x - 2, R.y - 2, R.w + 4, R.h + 4);
    ctx.clip();

    function trace(i, closed) {
      ctx.beginPath();
      if (closed) ctx.moveTo(X(-1), cy);
      for (var n = 0; n < SAMP; n++) {
        var px = X(-1 + 2 * n / (SAMP - 1)), py = Y(curve[i * SAMP + n]);
        (n || closed) ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
      }
      if (closed) { ctx.lineTo(X(1), cy); ctx.closePath(); }
    }

    /* --- the wash: what the leg in focus makes, and what it gives back ----- */
    for (i = 0; i < NF; i++) {
      var f = foc[i] * grow;
      if (f < 0.02) continue;

      ctx.save();
      ctx.beginPath();
      ctx.rect(gx0, R.y, gw, cy - R.y);
      ctx.clip();
      g = ctx.createLinearGradient(0, cy, 0, cy - R.h * 0.5);
      g.addColorStop(0, env.rgba(TONE[i], 0));
      g.addColorStop(1, env.rgba(TONE[i], 0.30 * f * boost));
      ctx.fillStyle = g;
      trace(i, true);
      ctx.fill();
      ctx.restore();

      ctx.save();
      ctx.beginPath();
      ctx.rect(gx0, cy, gw, R.y + R.h - cy);
      ctx.clip();
      g = ctx.createLinearGradient(0, cy, 0, cy + R.h * 0.5);
      g.addColorStop(0, env.rgba("bear", 0));
      g.addColorStop(1, env.rgba("bear", 0.36 * f * boost));
      ctx.fillStyle = g;
      trace(i, true);
      ctx.fill();
      ctx.restore();
    }

    /* --- the zero axes, which are the structure of the thing -------------- */
    /* A tick every quarter of the range and no numbers: the shape is the
       point, and the marker already reads the shock off in basis points. */
    ctx.strokeStyle = env.rgba("muted", 0.24 * boost);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(gx0, cy); ctx.lineTo(gx0 + gw, cy);
    ctx.moveTo(cx, cy - R.h / 2 * grow); ctx.lineTo(cx, cy + R.h / 2 * grow);
    for (k = -3; k <= 3; k++) {
      if (!k || Math.abs(k) * 0.25 > grow) continue;
      ctx.moveTo(X(k * 0.25), cy - 3);
      ctx.lineTo(X(k * 0.25), cy + 3);
    }
    ctx.stroke();

    // Where the market was, while it is somewhere else.
    var moved = base < 0 ? -base : base;
    if (moved > 0.012) {
      var pa = Math.min(1, moved * 8);
      ctx.strokeStyle = env.rgba("accent", 0.7 * pa * boost);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(X(-base), cy, 3.4, 0, 6.2832);
      ctx.stroke();
    }

    /* --- the ladder as it stood, after the market moves -------------------- */
    if (ghost.age < 2.6) {
      var ga = 1 - ghost.age / 2.6;
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 5]);
      for (i = 0; i < NF; i++) {
        ctx.strokeStyle = env.rgba(TONE[i], 0.55 * ga * ga * boost);
        ctx.beginPath();
        for (k = 0; k < SAMP; k++) {
          var hx = X(-1 + 2 * k / (SAMP - 1)), hy = Y(ghost.v[i * SAMP + k]);
          k ? ctx.lineTo(hx, hy) : ctx.moveTo(hx, hy);
        }
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }

    // Everything from here grows out of the origin with the intro.
    ctx.save();
    ctx.beginPath();
    ctx.rect(gx0, R.y - 2, gw, R.h + 4);
    ctx.clip();

    /* --- the delta-gamma approximation of the leg in focus ----------------- */
    /* Drawn only where it has left the leg. Through the middle the two are
       the same line, and dashes laid along a solid stroke just bead it; what
       is worth seeing is the place the approximation peels away. */
    ctx.lineWidth = 1.1;
    ctx.setLineDash([5, 5]);
    for (i = 0; i < NF; i++) {
      var qa = foc[i] * (0.34 + 0.46 * P.k);
      if (qa < 0.02) continue;
      ctx.strokeStyle = env.rgba(TONE[i], qa * boost);
      ctx.beginPath();
      var pen = false, wasOff = false, lastX = 0, lastY = 0;
      for (k = 0; k <= QS; k++) {
        s = -1 + 2 * k / QS;
        var qv = approxAt(i, s);
        var qx0 = X(s), qy0 = Y(qv);
        var off = Math.abs(qv - pnlAt(i, s)) * sy > 2.5;
        if (k && (off || wasOff)) {
          if (!pen) ctx.moveTo(lastX, lastY);
          ctx.lineTo(qx0, qy0);
          pen = true;
        } else {
          pen = false;
        }
        wasOff = off; lastX = qx0; lastY = qy0;
      }
      ctx.stroke();
    }
    ctx.setLineDash([]);

    /* --- the legs, one tone of the accent ramp each ----------------------- */
    /* A soft stroke under a crisp one, so each carries its own light, and the
       two the visitor is not reading step back while one is being read. */
    env.add();
    for (i = 0; i < NF; i++) {
      var dim = 1 - 0.42 * P.k * (1 - foc[i]);
      trace(i, false);
      ctx.strokeStyle = env.rgba(TONE[i], (env.light ? 0.07 : 0.11) * dim * (1 + 0.8 * foc[i]));
      ctx.lineWidth = 7;
      ctx.stroke();
      ctx.strokeStyle = env.rgba(TONE[i], ALPHA[i] * (0.82 + 0.18 * foc[i]) * dim * boost);
      ctx.lineWidth = 1.5 + 0.5 * foc[i];
      ctx.stroke();
    }
    env.norm();
    ctx.restore();

    /* --- the shock marker, read off the way a ladder is ------------------- */
    ctx.strokeStyle = env.rgba("accent-hi", (0.22 + 0.2 * P.k) * boost * live);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(mx, R.y);
    ctx.lineTo(mx, R.y + R.h);
    ctx.stroke();

    /* What delta-gamma gets wrong at this shock: the stretch of the marker
       between the approximation and the leg itself. */
    for (i = 0; i < NF; i++) {
      var ea = foc[i] * (0.5 + 0.5 * P.k) * live;
      if (ea < 0.02) continue;
      var y1 = Y(pnlAt(i, shock)), y2 = Y(approxAt(i, shock));
      var lost = y2 < R.y - 8 || y2 > R.y + R.h + 8 || y2 < -8 || y2 > env.H + 8;
      if (y2 < -40) y2 = -40;
      if (y2 > env.H + 40) y2 = env.H + 40;
      if (Math.abs(y2 - y1) < 1.5) continue;
      // Strongest at the leg and thinning toward the approximation, so a miss
      // that runs the height of the chart reads as a miss and not as a bar.
      g = ctx.createLinearGradient(0, y1, 0, y2);
      g.addColorStop(0, env.rgba("bear", 0.92 * ea * boost));
      g.addColorStop(1, env.rgba("bear", 0.26 * ea * boost));
      ctx.strokeStyle = g;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(mx, y1);
      ctx.lineTo(mx, y2);
      ctx.stroke();
      if (lost) continue;
      ctx.strokeStyle = env.rgba(TONE[i], 0.9 * ea * boost);
      ctx.lineWidth = 1.2;
      ctx.fillStyle = env.rgba(env.light ? "surface" : "page", ea);
      ctx.beginPath();
      ctx.arc(mx, y2, 2.9, 0, 6.2832);
      ctx.fill();
      ctx.stroke();
    }

    env.add();
    for (i = 0; i < NF; i++) {
      var dy = Y(pnlAt(i, shock));
      env.glow(TONE[i], mx, dy, 9 + 9 * foc[i], (0.35 + 0.4 * foc[i]) * live);
      ctx.fillStyle = env.rgba(foc[i] > 0.5 && !env.light ? "ink" : TONE[i],
                               (0.74 + 0.24 * foc[i]) * boost * live);
      ctx.beginPath();
      ctx.arc(mx, dy, 2.2 + 0.9 * foc[i], 0, 6.2832);
      ctx.fill();
    }

    /* --- a reading falling into the new origin ---------------------------- */
    /* The three points that were under the marker when the market moved are
       still on their curves, and re-basing carries all three to zero. */
    if (hit.age < 1.1) {
      var ha = 1 - hit.age / 1.1;
      for (i = 0; i < NF; i++) {
        var qx = X(hit.s - base), qy = Y(raw(i, hit.s) - ref[i]);
        env.glow(TONE[i], qx, qy, 16, 0.8 * ha);
        ctx.fillStyle = env.rgba("ink", 0.9 * ha * boost);
        ctx.beginPath();
        ctx.arc(qx, qy, 2.4, 0, 6.2832);
        ctx.fill();
      }
      var ru = V.clamp01((hit.age - 0.22) / 0.88);
      if (ru > 0) {
        ctx.strokeStyle = env.rgba("accent-hi", 0.7 * (1 - ru) * (1 - ru) * boost);
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(cx, cy, 5 + 52 * V.smooth(ru), 0, 6.2832);
        ctx.stroke();
      }
    }
    env.norm();

    ctx.restore();

    /* The box runs off the top and the right of the canvas, and nothing ends
       there. On the sides where it does not, the sheet thins out instead of
       stopping on the edge of a rectangle nobody can see. */
    var fw = Math.min(110, R.w * 0.11);
    V.fadeBox(ctx, R,
      fw,
      R.y > 0 ? fw * 0.6 : 0,
      R.x + R.w < env.W ? fw : 0,
      Math.min(70, R.h * 0.16));

    /* Keep the sheet off the copy. Measured against the real text box, so the
       curves genuinely are not there rather than being washed out behind it. */
    V.softErase(ctx, env.keepOut, 12, 54);

    caption(env, R);

    /* --- labels ----------------------------------------------------------- */
    if (R.w < 300) return;
    // Nothing is written where the marker has run back under the copy.
    var ko = env.keepOut;
    var clear = ko ? V.smooth((mx - (ko.x + ko.w + 14)) / 46) : 1;
    // The reading goes to the right of the marker and the shock to its left,
    // so the two can never land on each other; near the right edge they swap.
    var flip = mx > env.W - 170;

    ctx.save();
    ctx.textBaseline = "alphabetic";
    V.setFont(ctx, 8, 500);
    V.setTrack(ctx, 0.9);

    ctx.textAlign = "left";
    ctx.fillStyle = env.rgba("muted", 0.5 * boost * live);
    ctx.fillText("Δ PNL", cx + 8, Math.max(R.y + 22, 18));

    ctx.textAlign = flip ? "left" : "right";
    ctx.fillStyle = env.rgba(P.k > 0.3 ? "accent-hi" : "muted",
                             (0.52 + 0.4 * P.k) * boost * live * clear);
    ctx.fillText(signed(Math.round(shock * BP)) + " BP", mx + (flip ? 7 : -7), cy + 15);

    if (moved > 0.06) {
      ctx.textAlign = "center";
      ctx.fillStyle = env.rgba("muted", 0.6 * Math.min(1, moved * 6) * boost);
      ctx.fillText("PRIOR", X(-base), cy - 10);
    }

    /* The leg being read, and the approximation it is being read against. The
       plate goes on the far side of the leg from its approximation and the
       approximation's own label on the far side of that, so neither sits in
       the gap between them — the gap is the thing being shown. */
    var tips = [];
    if (P.k > 0.02) {
      var la = P.k * clear;
      ctx.textAlign = flip ? "right" : "left";
      for (i = 0; i < NF; i++) {
        if (foc[i] < 0.05) continue;
        var ly = Y(pnlAt(i, shock)), qy2 = Y(approxAt(i, shock));
        var under = qy2 >= ly;       // the approximation reads below the leg
        tips.push([ly, i, la * foc[i], !under]);
        if (Math.abs(qy2 - ly) > 1.5 && qy2 > Math.max(R.y, 0) + 12 &&
            qy2 < Math.min(R.y + R.h, env.H) - 16) {
          ctx.fillStyle = env.rgba("muted", 0.92 * la * foc[i] * boost);
          ctx.fillText("Δ–Γ APPROX", mx + (flip ? -10 : 10), qy2 + (under ? 13 : -7));
        }
      }
    }

    V.setTrack(ctx, 0);
    ctx.restore();

    // These plates name a leg and put up no number, so they stay as they are
    // on a band, where a plate that carries one is also marked as simulated.
    for (i = 0; i < tips.length; i++) {
      V.tip(env, mx, tips[i][0], [NAME[tips[i][1]], KIND[tips[i][1]]], tips[i][2],
            TONE[tips[i][1]], { below: tips[i][3], left: flip, plain: true });
    }
  }

  /* The caption sits low and to the right, in the quadrant a ladder only
     reaches when a leg is losing heavily to an up-shock — and it clears its
     own ground, so on the day one does the curve steps round it. */
  function caption(env, R) {
    var hint = V.hint(env, "READ A SHOCK", "MOVE THE MARKET");
    if (env.mode === "band") {
      V.hud(env, R.x + R.w - 2, R.y + R.h - 16, "SENSITIVITY SPIDER", null, hint, "right", true);
      return;
    }
    var m = Math.round(base * BP);
    var right = env.keepOut ? env.W - env.keepOut.x : env.W - 40;
    V.hud(env, right, R.y + R.h - 36,
      "SENSITIVITY SPIDER",
      "SIMULATED  ·  " + (m ? "MARKET " + signed(m) + " BP" : NF + " LEGS  ·  ±" + BP + " BP"),
      hint,
      "right", true);
  }

  /* ---------- Spec -------------------------------------------------------- */

  V.mount("sensitivity", {
    seed: function () {
      seed();
      build(0, 0);
    },

    frame: function (env) {
      var R = plotRect(env);
      env.hot = R;
      if (!R) return;            // no room to draw is no reason to solve
      build(env.t, env.reduced ? 0 : env.dt);
      ghost.age += env.dt;
      hit.age += env.dt;
      draw(env, R);
    },

    /* A click moves the market to the shock under it. The ladder as it stood
       is left on screen for a moment, and the reading that was taken there is
       followed into the new origin. */
    press: function (env, x) {
      var R = plotRect(env);
      if (!R || !ready) return;
      var s0 = (x - (R.x + R.w / 2)) / (R.w / 2);
      s0 = s0 < -1 ? -1 : s0 > 1 ? 1 : s0;
      var to = base + s0;
      to = to < -REACH ? -REACH : to > REACH ? REACH : to;
      if (Math.abs(to - base) < 0.02) return;

      ghost.v.set(curve);
      ghost.age = 0;
      hit.s = to;
      hit.age = 0;
      baseTo = to;
      baseK = 1;
    }
  });
})();
