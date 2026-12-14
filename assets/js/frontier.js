/* =============================================================================
   About-section background: a live mean-variance efficient frontier, drawn
   full bleed behind the copy the way the hero network is.

   Eight assets carry returns from a two-factor covariance model,
   Sigma = gamma * L L' + diag(delta^2), which is positive definite by
   construction, so nothing here can blow up numerically. The loadings, the
   idiosyncratic variances, the expected returns and the systemic weight gamma
   all drift on slow incommensurate sines, so the inputs are never quite the
   same twice — which is the honest part: a frontier is only ever as stable as
   the estimates under it.

   Each frame solves Sigma [a b] = [1 mu] by Gauss-Jordan and reads the closed
   form straight off the standard scalars

     A = 1'a,  B = 1'b,  C = mu'b,  D = AC - B^2
     sigma^2(m) = (A m^2 - 2B m + C) / D
     w(m)       = g + h m,   g = (C a - B b)/D,  h = (A b - B a)/D

   so the curve is the exact minimum-variance hyperbola rather than a fitted
   one, and w(m) gives the real weight vector behind any point on it — which is
   what the scatter is built from, and what the visitor reads when they take
   the travelling portfolio in hand. The upper branch is drawn bright because
   it is the part that is actually efficient; the lower branch is drawn dim
   because it is not. A cloud of portfolios fills the interior, each lit by how
   much return it earns for its risk, so the cloud is brightest around the
   tangency portfolio — where it should be.

   That stability is drawn too. A handful of fainter frontiers shadow the
   bright one: the same covariance, re-solved against expected returns that
   have each been nudged by a little estimation error. They never sit still
   and they never agree, and the band they sweep out is how much of the curve
   is signal. The elimination that solves for the frontier carries their
   right-hand sides along with it, so they cost a few dozen flops each.

   Watch gamma: as systemic correlation rises the bullet narrows and the
   frontier flattens — diversification stops paying, the same way the hero
   network contracts toward one hub when correlations rise.

   Cost. The scatter is the only expensive part — a thousand-odd portfolios,
   each a K^2 quadratic form. It is therefore rendered into an offscreen
   layer a few times a second rather than every frame, in a handful of
   brightness buckets so the whole cloud is six fills, and blitted with an
   affine correction that maps the window it was drawn in onto the window
   showing now, so the cloud stays registered to the curve however the view
   drifts. Everything that has to be smooth — the curves, the travelling dot
   and its trail — is a few dozen operations and runs every frame.
   ========================================================================== */

(function () {
  "use strict";

  var V = window.FZViz;
  if (!V) return;

  /* ---------- Tunables ---------------------------------------------------- */

  var K = 8;             // assets
  var F = 2;             // factors
  var G = 4;             // resampled frontiers shadowing the real one
  var CLOUD_MAX = 1500;  // allocation ceiling for the scatter
  var CLOUD_AREA = 300;  // one portfolio per this many square px of plot
  var CURVE = 108;       // samples along the frontier
  var GCURVE = 44;       // …and along each resample
  var SWEEP = 0.075;     // cycles/sec of the dot's travel along the frontier
  var LAYER_EVERY = 7;   // frames between scatter re-renders
  var NOISE = 0.0062;    // estimation error on an expected return, in return units
  var BINS = 6;          // brightness buckets the cloud is drawn in
  var TRAIL = 30;        // positions the travelling dot remembers

  /* ---------- Model state ------------------------------------------------- */

  var mu = new Float64Array(K);
  var sig = new Float64Array(K * K);
  var L = new Float64Array(K * F);
  var del = new Float64Array(K);

  var NC = K + 2 + G;
  var aug = new Float64Array(K * NC);
  var av = new Float64Array(K);   // Sigma^-1 1
  var bv = new Float64Array(K);   // Sigma^-1 mu
  var gv = new Float64Array(K);   // weight intercept
  var hv = new Float64Array(K);   // weight slope

  // The resamples: their expected returns, and the scalars of their frontiers.
  var rmu = new Float64Array(G * K);
  var rB = new Float64Array(G), rC = new Float64Array(G), rD = new Float64Array(G);
  var rph = [];

  var asset = [];
  var cn = 0;                                  // active scatter count
  var cfrac = new Float64Array(CLOUD_MAX);     // where along the return band
  var cspr = new Float64Array(CLOUD_MAX);      // how far off the frontier
  var cnz = new Float64Array(CLOUD_MAX * K);   // fixed de-meaned deviation
  var cs = new Float64Array(CLOUD_MAX);        // scatter sigma
  var cm = new Float64Array(CLOUD_MAX);        // scatter mu
  var ce = new Float64Array(CLOUD_MAX);        // scatter brightness, 0..1
  var tw = new Float64Array(K);                // scratch weights

  // Frontier scalars for the current frame.
  var A = 1, B = 0, C = 0, D = 1, mMv = 0, sMv = 0;
  var rf = 0, mTan = 0, sTan = 0, ok = false;

  /* A re-estimate: the visitor's click hands every expected return a fresh
     error, which arrives quickly and wears off slowly, and the frontier that
     was there a moment ago is left behind as a ghost to measure the move by. */
  var jolt = new Float64Array(K), joltTo = new Float64Array(K);
  var joltK = 0;
  var ghost = { s: new Float64Array(CURVE + 1), m: new Float64Array(CURVE + 1), age: 1e9 };

  // The travelling portfolio: its target return, and where it has just been.
  var dotM = 0, dotReady = false;
  var trail = new Float64Array(TRAIL), trailN = 0;
  var wts = new Float64Array(K), wScale = 1;

  /* View window, and the target it eases toward. These are deliberately two
     objects: the target is only recomputed when the scatter is, a few times a
     second, but the easing has to run every single frame. Easing inside the
     scatter refresh instead makes the whole frame — and with it the nose of the
     curve, which is its sharpest feature — step about eight times a second
     rather than move, which reads as a wobble. */
  var view = { x0: 0, x1: 0.3, y0: 0, y1: 0.16, ready: false };
  var vt = { x0: 0, x1: 0.3, y0: 0, y1: 0.16 };
  var EASE = 0.025;

  // Offscreen scatter layer and the window it was drawn in.
  var layer = null, lctx = null;
  var lw = 0, lh = 0, ldpr = 0, lage = 1e9;
  var lview = { x0: 0, x1: 1, y0: 0, y1: 1 };

  function rnd(lo, hi) { return lo + Math.random() * (hi - lo); }

  function gauss() {
    var u = 1 - Math.random(), v = Math.random();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(6.283185307 * v);
  }

  /* ---------- Geometry ---------------------------------------------------- */

  /* The chart runs from behind the tail of the section head out to the right
     edge, the way the hero network runs out from behind the name, with the
     scrim in the stylesheet keeping the copy readable over it.

     The box is kept near 7:4 on purpose. A hyperbola stretched much wider than
     that stops reading as a bullet and turns into a diagonal streak, so the
     chart grows by taking height up to the cards — which are opaque and would
     cover anything drawn under them — rather than by running the full width. */
  function plotRect(env) {
    // On a narrow screen the chart is a figure above the copy, not a backdrop
    // beside it. The harness says which and hands over the box; the bullet
    // keeps its proportion in it rather than being stretched across the band.
    if (env.mode === "band") return V.bandRect(env, 1.5);
    var W = env.W, H = env.H;
    if (W < 760 || H < 260) return null;
    /* The chart is erased where the copy sits, so the nose and the travelling
       dot — the parts worth seeing — have to start clear of it. That edge is
       taken from the harness's measurement of the real text box rather than a
       fraction eyeballed at one width, so it holds wherever the copy reflows.
       The box still runs past the right edge, so the high-risk tail of the
       cloud bleeds off the canvas instead of ending on a vertical cut. */
    var k = env.keepOut;
    var edge = k ? k.x + k.w : W * 0.64;
    var x = Math.max(W * 0.50, edge + 66);
    var w = W * 1.08 - x;
    if (w < 250) return null;
    // The box starts above the canvas so the top of the bullet bleeds off the
    // edge instead of ending on a hard horizontal cut, and stops just short of
    // the cards.
    var y = H * -0.05;
    return { x: x, y: y, w: w, h: Math.min(H * 0.53, w / 1.35) };
  }

  /* ---------- Seed -------------------------------------------------------- */

  function seedModel(env) {
    var i, j, p;

    asset = [];
    for (i = 0; i < K; i++) {
      var beta = 0.085 + 0.075 * (i / (K - 1));      // market exposure ladder
      asset.push({
        // Expected return rises with market exposure, plus a little dispersion.
        m0: 0.030 + 1.02 * (beta - 0.085) + rnd(-0.006, 0.010),
        mA: rnd(0.004, 0.011), mW: rnd(0.055, 0.115), mP: rnd(0, 6.283),
        l0: beta, l0A: rnd(0.006, 0.016), l0W: rnd(0.04, 0.09), l0P: rnd(0, 6.283),
        // Style factor, signed, so some pairs genuinely diversify each other.
        l1: 0.062 * Math.cos(6.283 * i / K + 0.7),
        l1A: rnd(0.010, 0.026), l1W: rnd(0.05, 0.10), l1P: rnd(0, 6.283),
        d0: rnd(0.052, 0.098), dA: rnd(0.10, 0.26), dW: rnd(0.06, 0.13), dP: rnd(0, 6.283)
      });
    }

    /* Each resample's error on each expected return: two slow sines, so the
       shadows wander rather than jitter. Slow enough to read as a different
       estimate, quick enough that the band is seen to be a band. */
    rph = [];
    for (i = 0; i < G * K; i++) {
      rph.push({
        a1: rnd(0.55, 1.0), w1: rnd(0.11, 0.24), p1: rnd(0, 6.283),
        a2: rnd(0.25, 0.6), w2: rnd(0.27, 0.46), p2: rnd(0, 6.283)
      });
    }

    // Scatter density follows the area on show, so a wide screen does not get
    // a sparse dusting and a small one does not pay for points nobody sees.
    var R = plotRect(env);
    var want = R ? Math.round(R.w * R.h / CLOUD_AREA) : 420;
    cn = Math.max(280, Math.min(CLOUD_MAX, want));

    /* Each scatter point is a frontier portfolio at some target return, pushed
       off the curve by a fixed deviation. The deviation is de-meaned so the
       weights still sum to one exactly — no renormalisation that could blow up
       — and because a zero deviation lands exactly on the curve, the scatter
       has the frontier as its true left boundary. Sampling around equal weight
       instead would never reach the low-return end and the bullet would have
       no nose. */
    for (p = 0; p < cn; p++) {
      var s = 0;
      for (j = 0; j < K; j++) { tw[j] = gauss(); s += tw[j]; }
      s /= K;
      for (j = 0; j < K; j++) cnz[p * K + j] = tw[j] - s;
      cfrac[p] = Math.random();
      cspr[p] = 0.31 * Math.pow(Math.random(), 0.80);
    }

    jolt.fill(0); joltTo.fill(0); joltK = 0;
    ghost.age = 1e9;
    dotReady = false; trailN = 0;
  }

  /* ---------- Per-frame model --------------------------------------------- */

  function build(t, dt) {
    var i, j, k;

    // Systemic weight on the factor block: the regime dial. Two incommensurate
    // sines so it never settles into an obvious loop.
    var gamma = 1.02 + 0.42 * Math.sin(t * 0.043) + 0.20 * Math.sin(t * 0.017 + 1.3);
    if (gamma < 0.35) gamma = 0.35;

    // A re-estimate arrives in a third of a second and wears off over several.
    joltK *= Math.exp(-dt / 4.2);
    var e = 1 - Math.exp(-dt * 7);

    for (i = 0; i < K; i++) {
      var a = asset[i];
      jolt[i] += (joltTo[i] * joltK - jolt[i]) * e;
      mu[i] = a.m0 + a.mA * Math.sin(t * a.mW + a.mP) + jolt[i];
      L[i * F] = a.l0 + a.l0A * Math.sin(t * a.l0W + a.l0P);
      L[i * F + 1] = a.l1 + a.l1A * Math.sin(t * a.l1W + a.l1P);
      del[i] = a.d0 * (1 + a.dA * Math.sin(t * a.dW + a.dP));
    }

    for (k = 0; k < G; k++) {
      for (i = 0; i < K; i++) {
        var q = rph[k * K + i];
        rmu[k * K + i] = mu[i] + NOISE *
          (q.a1 * Math.sin(t * q.w1 + q.p1) + q.a2 * Math.sin(t * q.w2 + q.p2));
      }
    }

    for (i = 0; i < K; i++) {
      for (j = i; j < K; j++) {
        var v = gamma * (L[i * F] * L[j * F] + L[i * F + 1] * L[j * F + 1]);
        if (i === j) v += del[i] * del[i];
        sig[i * K + j] = v;
        sig[j * K + i] = v;
      }
    }
  }

  /* Gauss-Jordan on [Sigma | 1 | mu | mu_1 … mu_G] with partial pivoting. One
     elimination, every right-hand side: the resamples share the covariance, so
     solving for them is a few extra columns rather than G more solves. K = 8,
     so this is a few hundred flops — nothing next to the scatter it feeds. */
  function solve() {
    var i, j, r, c, k;

    for (i = 0; i < K; i++) {
      for (j = 0; j < K; j++) aug[i * NC + j] = sig[i * K + j];
      aug[i * NC + K] = 1;
      aug[i * NC + K + 1] = mu[i];
      for (k = 0; k < G; k++) aug[i * NC + K + 2 + k] = rmu[k * K + i];
    }

    for (c = 0; c < K; c++) {
      var piv = c, big = Math.abs(aug[c * NC + c]);
      for (r = c + 1; r < K; r++) {
        var m = Math.abs(aug[r * NC + c]);
        if (m > big) { big = m; piv = r; }
      }
      if (big < 1e-13) return false;

      if (piv !== c) {
        for (j = c; j < NC; j++) {
          var tmp = aug[c * NC + j];
          aug[c * NC + j] = aug[piv * NC + j];
          aug[piv * NC + j] = tmp;
        }
      }

      var d = aug[c * NC + c];
      for (j = c; j < NC; j++) aug[c * NC + j] /= d;

      for (r = 0; r < K; r++) {
        if (r === c) continue;
        var f = aug[r * NC + c];
        if (f === 0) continue;
        for (j = c; j < NC; j++) aug[r * NC + j] -= f * aug[c * NC + j];
      }
    }

    for (i = 0; i < K; i++) {
      av[i] = aug[i * NC + K];
      bv[i] = aug[i * NC + K + 1];
    }
    return true;
  }

  function scalars() {
    var i, k;
    A = 0; B = 0; C = 0;
    for (i = 0; i < K; i++) { A += av[i]; B += bv[i]; C += mu[i] * bv[i]; }
    D = A * C - B * B;
    if (!(A > 1e-9) || !(D > 1e-12)) return false;

    mMv = B / A;
    sMv = Math.sqrt(1 / A);

    for (i = 0; i < K; i++) {
      gv[i] = (C * av[i] - B * bv[i]) / D;
      hv[i] = (A * bv[i] - B * av[i]) / D;
    }

    // The resamples share A — it does not depend on the expected returns.
    for (k = 0; k < G; k++) {
      var b = 0, c = 0;
      for (i = 0; i < K; i++) {
        var x = aug[i * NC + K + 2 + k];
        b += x;
        c += rmu[k * K + i] * x;
      }
      rB[k] = b; rC[k] = c; rD[k] = A * c - b * b;
    }
    return true;
  }

  // sigma for a target return m, straight off the closed form.
  function sigmaAt(m) {
    var v = (A * m * m - 2 * B * m + C) / D;
    return v > 0 ? Math.sqrt(v) : 0;
  }

  function sigmaOf(k, m) {
    var v = (A * m * m - 2 * rB[k] * m + rC[k]) / rD[k];
    return v > 0 ? Math.sqrt(v) : 0;
  }

  /* Cheap, every frame: the curve, the markers and the dot all come from here. */
  function core(t, dt) {
    build(t, dt);
    ok = solve() && scalars();
    if (!ok) return;

    // Risk-free rate: drifts, but pinned below the minimum-variance return so
    // the tangency always lands on the efficient branch.
    var target = 0.019 + 0.006 * Math.sin(t * 0.031 + 0.4);
    var cap = mMv - 0.004;
    rf = target < cap ? target : cap;

    var den = B - rf * A;
    if (Math.abs(den) > 1e-10) {
      mTan = (C - rf * B) / den;
      sTan = sigmaAt(mTan);
    } else {
      mTan = mMv; sTan = sMv;
    }
  }

  /* Expensive, a few times a second: the scatter, and the window that frames
     it. */
  function scatter() {
    var i, j, p;
    var muMax = mu[0];
    for (i = 1; i < K; i++) if (mu[i] > muMax) muMax = mu[i];
    var rng = muMax - mMv;
    if (!(rng > 1e-5)) rng = 0.02;

    /* How much of each branch is on show, and so what the silhouette reads as.
       The minimum-variance point is a vertical tangent, so showing the lower
       branch symmetrically turns the nose into a rounded protrusion. Keeping
       the inefficient branch to a sliver leaves a frontier that rises out of
       the bottom left instead, which is both the more elegant shape and the
       one people actually draw. The upper bound is extended to compensate, so
       trimming the band does not stretch the curve vertically and steepen it. */
    var bLo = mMv - 0.06 * rng;
    var bHi = mMv + 1.36 * rng;
    var sMax = sMv;

    // The best reward for risk on offer: the slope of the capital market line.
    var top = sTan > 1e-9 ? (mTan - rf) / sTan : 1;
    if (!(top > 1e-9)) top = 1;

    for (p = 0; p < cn; p++) {
      var base = p * K;
      var mt = bLo + cfrac[p] * (bHi - bLo);
      var sp = cspr[p];
      var m = 0, v = 0;

      for (i = 0; i < K; i++) tw[i] = gv[i] + hv[i] * mt + sp * cnz[base + i];
      for (i = 0; i < K; i++) {
        var wi = tw[i];
        m += wi * mu[i];
        var row = i * K;
        for (j = 0; j < K; j++) v += wi * tw[j] * sig[row + j];
      }

      var s = v > 0 ? Math.sqrt(v) : 0;
      cm[p] = m;
      cs[p] = s;
      /* Two things make a portfolio worth lighting: how close it sits to the
         frontier at its own return, and how much return it earns per unit of
         risk next to the best on offer. The first keeps the edge of the bullet
         crisp from nose to tail; the second puts the glow where the tangency
         is. Either alone loses one of those. */
      var close = s > 1e-9 ? sigmaAt(m) / s : 0;
      var reward = s > 1e-9 ? (m - rf) / s / top : 0;
      if (reward < 0) reward = 0; else if (reward > 1) reward = 1;
      ce[p] = 0.5 * close * close + 0.5 * reward * reward;
      if (s > sMax) sMax = s;
    }

    /* Frame the bullet. The capital market line still starts at the risk-free
       rate; it just enters from off-plot and gets clipped, which is the right
       trade — the interesting geometry is the cloud, not the empty quadrant
       between zero and the minimum-variance point. */
    vt.x0 = Math.max(0, sMv - (sMax - sMv) * 0.10);
    vt.x1 = sMax * 1.03;
    vt.y0 = bLo;
    vt.y1 = bHi;

    if (!view.ready) {
      view.x0 = vt.x0; view.x1 = vt.x1; view.y0 = vt.y0; view.y1 = vt.y1;
      view.ready = true;
    }
  }

  /* Every frame, without exception. The scatter layer is blitted through an
     affine correction onto whatever window is showing now, so cloud and curve
     stay registered no matter how fast or slow this eases. */
  function easeView() {
    if (!view.ready) return;
    view.x0 += (vt.x0 - view.x0) * EASE;
    view.x1 += (vt.x1 - view.x1) * EASE;
    view.y0 += (vt.y0 - view.y0) * EASE;
    view.y1 += (vt.y1 - view.y1) * EASE;
  }

  /* ---------- Scatter layer ----------------------------------------------- */

  /* Six fills rather than a thousand: every portfolio falls into one of six
     brightness buckets, each bucket is one path, and brighter buckets are
     drawn a little larger and from a lighter tone. Light adds on the dark
     ground, so where the cloud is dense along the frontier it glows of its
     own accord. */
  var BIN_TONE = ["accent-2", "accent-2", "accent", "accent", "accent-hi", "ink"];
  var BIN_A = [0.20, 0.30, 0.38, 0.52, 0.66, 0.86];
  var BIN_S = [1.1, 1.2, 1.3, 1.5, 1.7, 2.0];

  function renderLayer(env, R) {
    var w = Math.max(1, Math.ceil(R.w));
    var h = Math.max(1, Math.ceil(R.h));

    if (!layer) {
      layer = document.createElement("canvas");
      lctx = layer.getContext("2d", { alpha: true });
    }
    if (lw !== w || lh !== h || ldpr !== env.dpr) {
      layer.width = Math.round(w * env.dpr);
      layer.height = Math.round(h * env.dpr);
      lw = w; lh = h; ldpr = env.dpr;
    }

    lctx.setTransform(env.dpr, 0, 0, env.dpr, 0, 0);
    lctx.globalCompositeOperation = "source-over";
    lctx.clearRect(0, 0, w, h);
    lctx.globalCompositeOperation = env.light ? "source-over" : "lighter";

    var spanX = Math.max(view.x1 - view.x0, 1e-6);
    var spanY = Math.max(view.y1 - view.y0, 1e-6);
    var kx = w / spanX, ky = h / spanY;
    var boost = env.light ? 1.3 : 1;

    for (var b = 0; b < BINS; b++) {
      var sz = BIN_S[b], half = sz / 2;
      lctx.fillStyle = env.rgba(env.light && b === 5 ? "accent-hi" : BIN_TONE[b], BIN_A[b] * boost);
      lctx.beginPath();
      for (var p = 0; p < cn; p++) {
        var q = (ce[p] * BINS) | 0;
        if (q >= BINS) q = BINS - 1;
        if (q !== b) continue;
        lctx.rect((cs[p] - view.x0) * kx - half, h - (cm[p] - view.y0) * ky - half, sz, sz);
      }
      lctx.fill();
    }

    // Remember the window this was drawn in so the blit can correct for drift.
    lview.x0 = view.x0; lview.x1 = view.x1;
    lview.y0 = view.y0; lview.y1 = view.y1;
    lage = 0;
  }

  /* ---------- Draw -------------------------------------------------------- */

  function draw(env, R) {
    var ctx = env.ctx;
    var P = env.pointer;
    // Deep navy on white needs more alpha than pale blue on near-black.
    var boost = env.light ? 1.4 : 1;

    var spanX = Math.max(view.x1 - view.x0, 1e-6);
    var spanY = Math.max(view.y1 - view.y0, 1e-6);
    var sx = R.w / spanX;
    var sy = R.h / spanY;
    function X(s) { return R.x + (s - view.x0) * sx; }
    function Y(m) { return R.y + R.h - (m - view.y0) * sy; }

    var i, k;

    /* The intro: the cloud condenses, then the frontier is drawn up out of
       its nose. */
    var mist = V.smooth(env.intro / 0.55);
    var drawn = V.smooth((env.intro - 0.2) / 0.8);

    ctx.save();
    ctx.beginPath();
    ctx.rect(R.x - 2, R.y - 2, R.w + 4, R.h + 4);
    ctx.clip();

    /* --- the scatter, blitted from its layer ------------------------------ */
    if (layer && lw > 0) {
      ctx.globalAlpha = mist;
      ctx.drawImage(
        layer,
        X(lview.x0),
        Y(lview.y1),
        (lview.x1 - lview.x0) * sx,
        (lview.y1 - lview.y0) * sy
      );
      ctx.globalAlpha = 1;
    }

    /* The box bleeds off the top of the canvas, so the top of the return band
       is not actually on screen. Cap the dot's travel at what is visible, or
       it spends part of every sweep out of sight. */
    var mTop = view.y0 + (R.y + R.h - 20) / sy;
    if (!(mTop > mMv) || mTop > view.y1) mTop = view.y1;
    var span = mTop - mMv;

    /* Where the travelling portfolio is headed: up the efficient branch and
       back on its own, or to the return the visitor is pointing at. It eases
       there either way, so taking it in hand and letting it go are both
       smooth. */
    var auto = dotReturn(env.t, mTop);
    var want = auto;
    if (P.k > 0) {
      var mp = view.y0 + (R.y + R.h - P.y) / sy;
      if (mp < mMv + span * 0.02) mp = mMv + span * 0.02;
      if (mp > mTop) mp = mTop;
      want = auto + (mp - auto) * P.k;
    }
    if (!dotReady || env.reduced) { dotM = want; dotReady = true; }
    dotM += (want - dotM) * (1 - Math.exp(-env.dt * (P.k > 0.5 ? 13 : 30)));
    var dot = dotM;
    if (dot > mMv + span * drawn) dot = mMv + span * drawn;

    env.add();

    /* --- the resamples: the same frontier under slightly different inputs -- */
    ctx.lineWidth = 1;
    for (k = 0; k < G; k++) {
      if (!(rD[k] > 1e-12)) continue;
      var m0k = rB[k] / A;
      ctx.strokeStyle = env.rgba("accent", (0.15 + 0.03 * k) * boost * drawn);
      ctx.beginPath();
      for (i = 0; i <= GCURVE; i++) {
        var mk = m0k + (view.y1 - m0k) * drawn * (i / GCURVE);
        var xk = X(sigmaOf(k, mk)), yk = Y(mk);
        i ? ctx.lineTo(xk, yk) : ctx.moveTo(xk, yk);
      }
      ctx.stroke();
    }

    /* --- the frontier that was, after a re-estimate ------------------------ */
    if (ghost.age < 3.4) {
      var ga = 1 - ghost.age / 3.4;
      ctx.strokeStyle = env.rgba("accent-hi", 0.5 * ga * ga * boost);
      ctx.lineWidth = 1.2;
      ctx.setLineDash([3, 5]);
      ctx.beginPath();
      for (i = 0; i <= CURVE; i++) {
        i ? ctx.lineTo(X(ghost.s[i]), Y(ghost.m[i])) : ctx.moveTo(X(ghost.s[i]), Y(ghost.m[i]));
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    /* --- the capital market line, only while the visitor is reading -------- */
    /* At rest it is deliberately not drawn: a straight line cutting across the
       picture fights the curve rather than supporting it. In the hand it is
       worth its place — it is what makes the tangency portfolio the tangency
       portfolio — so it fades in with the pointer and out again. */
    if (P.k > 0.02 && sTan > 1e-6) {
      var slope = (mTan - rf) / sTan;
      var s1 = view.x1 * 1.05;
      ctx.strokeStyle = env.rgba("accent-2", 0.42 * P.k * boost);
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 6]);
      ctx.beginPath();
      ctx.moveTo(X(view.x0), Y(rf + slope * view.x0));
      ctx.lineTo(X(s1), Y(rf + slope * s1));
      ctx.stroke();
      ctx.setLineDash([]);
    }

    /* --- the frontier ----------------------------------------------------- */
    // Lower (inefficient) branch, deliberately dim.
    ctx.strokeStyle = env.rgba("accent", 0.24 * boost * drawn);
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (i = 0; i <= CURVE; i++) {
      var ml = view.y0 + (mMv - view.y0) * (i / CURVE);
      var xl = X(sigmaAt(ml)), yl = Y(ml);
      i ? ctx.lineTo(xl, yl) : ctx.moveTo(xl, yl);
    }
    ctx.stroke();

    // Upper (efficient) branch, the bright one: a soft stroke under a crisp
    // one, so it carries its own light.
    ctx.beginPath();
    for (i = 0; i <= CURVE; i++) {
      var mup = mMv + (view.y1 - mMv) * drawn * (i / CURVE);
      var xu = X(sigmaAt(mup)), yu = Y(mup);
      i ? ctx.lineTo(xu, yu) : ctx.moveTo(xu, yu);
    }
    ctx.strokeStyle = env.rgba("accent", (env.light ? 0.10 : 0.16) * drawn);
    ctx.lineWidth = 7;
    ctx.stroke();
    ctx.strokeStyle = env.rgba("accent-hi", 0.72 * boost * drawn);
    ctx.lineWidth = 1.7;
    ctx.stroke();

    // The trail of the travelling portfolio: where it has just been, fading.
    if (!env.reduced) {
      if (trailN < TRAIL) trail[trailN++] = dot;
      else { trail.copyWithin(0, 1); trail[TRAIL - 1] = dot; }
    }
    ctx.lineWidth = 2.2;
    ctx.lineCap = "round";
    for (i = 1; i < trailN; i++) {
      var f = i / trailN;
      ctx.strokeStyle = env.rgba("ink", 0.7 * f * f * boost);
      ctx.beginPath();
      ctx.moveTo(X(sigmaAt(trail[i - 1])), Y(trail[i - 1]));
      ctx.lineTo(X(sigmaAt(trail[i])), Y(trail[i]));
      ctx.stroke();
    }
    ctx.lineCap = "butt";

    /* --- markers ---------------------------------------------------------- */
    var nx = X(sMv), ny = Y(mMv);
    env.glow("accent", nx, ny, 13, 0.5 * drawn);
    ring(ctx, nx, ny, 3.8, env.rgba("accent", 0.72 * boost * drawn));
    var tx = X(sTan), ty = Y(mTan);
    var tanOn = sTan > 1e-6 && mTan <= mMv + (view.y1 - mMv) * drawn;
    if (tanOn) {
      env.glow("accent-hi", tx, ty, 18 + 3 * Math.sin(env.t * 1.7), 0.55);
      ring(ctx, tx, ty, 5, env.rgba("accent-hi", 0.86 * boost));
    }

    /* --- the travelling portfolio ----------------------------------------- */
    var dx = X(sigmaAt(dot)), dy = Y(dot);
    env.glow("accent-hi", dx, dy, 22 + 8 * P.k, 0.85 * drawn);
    ctx.fillStyle = env.rgba(env.light ? "accent-hi" : "ink", 0.98 * drawn);
    ctx.beginPath();
    ctx.arc(dx, dy, 3.3 + 0.8 * P.k, 0, 6.2832);
    ctx.fill();

    env.norm();
    ctx.restore();

    /* Keep the chart off the copy. Measured against the real text box, so the
       curve genuinely is not there rather than being washed out behind it. */
    V.softErase(ctx, env.keepOut, 12, 54);

    /* --- what the visitor is holding --------------------------------------- */
    if (P.k > 0.02) {
      V.setFont(ctx, 8, 500);
      V.setTrack(ctx, 0.9);
      ctx.fillStyle = env.rgba("muted", 0.85 * P.k * boost);
      ctx.textAlign = "right";
      // On a phone the vertex is too near the edge for the whole name.
      var mv = "MIN VARIANCE";
      if (nx - 10 - ctx.measureText(mv).width < 6) mv = "MIN VAR";
      ctx.fillText(mv, nx - 10, ny + 3);
      if (tanOn) ctx.fillText("TANGENCY", tx - 11, ty - 6);
      ctx.textAlign = "left";
      V.setTrack(ctx, 0);
      weights(env, dx, dy, dot, R);
    }

    caption(env, R);
  }

  /* The book behind the point in hand: w(m) = g + h m, one bar an asset, long
     above the line and short below it. Moving along the curve is re-weighting
     the book, and this is where that can be watched. It sits up and to the
     left of the portfolio — the side of the frontier nothing can reach, so
     there is never anything under it. */
  function weights(env, dx, dy, m, R) {
    var ctx = env.ctx, P = env.pointer;
    var boost = env.light ? 1.3 : 1;
    var i, peak = 1e-6;

    for (i = 0; i < K; i++) {
      var w = gv[i] + hv[i] * m;
      wts[i] += (w - wts[i]) * (1 - Math.exp(-env.dt * 14));
      var a = wts[i] < 0 ? -wts[i] : wts[i];
      if (a > peak) peak = a;
    }
    wScale += (peak - wScale) * (1 - Math.exp(-env.dt * 5));

    var bw = 5, gap = 3, half = 19;
    var gw = K * bw + (K - 1) * gap;
    var gx = dx - gw - 30, gy = dy - half - 26;
    var left = Math.max(R.x + 4, (env.keepOut ? env.keepOut.x + env.keepOut.w + 16 : 0));
    if (gx < left) gx = left;
    if (gy < half + 22) gy = half + 22;

    ctx.strokeStyle = env.rgba("muted", 0.4 * P.k * boost);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(gx + gw + 6, gy + 6);
    ctx.lineTo(dx - 6, dy - 6);
    ctx.moveTo(gx - 3, gy);
    ctx.lineTo(gx + gw + 3, gy);
    ctx.stroke();

    for (i = 0; i < K; i++) {
      var h = wts[i] / Math.max(wScale, 1e-6) * half;
      ctx.fillStyle = env.rgba(h >= 0 ? "accent-hi" : "bear", 0.88 * P.k * boost);
      if (h >= 0) ctx.fillRect(gx + i * (bw + gap), gy - h, bw, h);
      else ctx.fillRect(gx + i * (bw + gap), gy, bw, -h);
    }

    V.setFont(ctx, 8, 500);
    V.setTrack(ctx, 0.9);
    ctx.fillStyle = env.rgba("muted", 0.85 * P.k * boost);
    ctx.fillText("WEIGHTS  ·  LONG / SHORT", gx - 3, gy - half - 8);
    V.setTrack(ctx, 0);
  }

  /* The caption sits in the one corner of the plot that stays empty: low and
     to the right, under the curve and beyond the reach of the cloud, which
     thins out quickly at the low-return end. The other empty region — up and
     to the left, where no portfolio can be — belongs to the weights. Its right
     edge is the page column's, taken by symmetry from the measured copy. */
  function caption(env, R) {
    var hint = V.hint(env, "RE-WEIGHT", "RE-ESTIMATE");
    if (env.mode === "band") {
      V.hud(env, R.x + R.w - 2, R.y + R.h - 16, "EFFICIENT FRONTIER", null, hint, "right");
      return;
    }
    var right = env.keepOut ? env.W - env.keepOut.x : env.W - 40;
    V.hud(env, right, R.y + R.h - 36,
      "EFFICIENT FRONTIER",
      "SIMULATED  ·  " + K + " ASSETS",
      hint,
      "right");
  }

  function ring(ctx, x, y, r, stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 6.2832);
    ctx.stroke();
  }

  /* Target return of the dot: a smooth sweep up the efficient branch and back,
     easing at both ends because cos does it for free. */
  function dotReturn(t, mTop) {
    var u = 0.5 - 0.5 * Math.cos(t * SWEEP * 6.2832);
    return mMv + (mTop - mMv) * (0.04 + 0.94 * u);
  }

  /* ---------- Spec -------------------------------------------------------- */

  V.mount("frontier", {
    seed: function (env) {
      seedModel(env);
      view.ready = false;
      lage = 1e9;
      // One pass is enough: the first scatter() sets the window outright
      // rather than easing into it, so nothing visibly zooms on load.
      core(0, 0);
      if (ok) scatter();
    },

    frame: function (env) {
      var R = plotRect(env);
      env.hot = R;
      if (!R) return;            // no room to draw is no reason to solve

      core(env.t, env.reduced ? 0 : env.dt);
      if (!ok) return;
      ghost.age += env.dt;

      var refresh = (++lage >= LAYER_EVERY);
      if (refresh) scatter();        // new points, and a new view target
      easeView();                    // every frame, so the frame never steps
      if (refresh) renderLayer(env, R);

      draw(env, R);
    },

    /* A click re-estimates: every expected return gets a fresh error, the
       frontier moves to wherever that puts it, and the curve it left is held
       on screen for a moment so the size of the move can be seen. */
    press: function () {
      if (!ok) return;
      for (var i = 0; i <= CURVE; i++) {
        var m = mMv + (view.y1 - mMv) * (i / CURVE);
        ghost.m[i] = m;
        ghost.s[i] = sigmaAt(m);
      }
      ghost.age = 0;
      for (i = 0; i < K; i++) joltTo[i] = rnd(-0.016, 0.016);
      joltK = 1;
    }
  });
})();
