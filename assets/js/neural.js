/* =============================================================================
   Toolkit background, second head: a neural network, training.

   A small multilayer perceptron — seven features in, three hidden layers, two
   regimes out — and it is genuinely trained, on fake data shaped like the
   regime problem: online gradient descent, one sample at a time, cross-entropy
   on a softmax. What is drawn is the two passes that make up one step.
   Forward, a sample's activations travel left to right along the weights,
   every connection carrying a pulse as bright as the signal on it, until the
   output layer calls the regime. Backward, the error travels right to left the
   same way, and then the weights move — so the web of connections visibly
   redraws as the network learns. Every so often the data-generating regime
   changes, the loss jumps, and it has to learn again; it never settles.

   The two passes are two colours. Forward is the page's own light. Backward
   is the loss colour, and only as bright as the error it is carrying: when
   the call was right and confident there is almost nothing to send back and
   the backward pass is a whisper, and when it was wrong the whole network
   lights up coral from the output end. So how well it is doing can be read
   off the picture without reading a number — though the number is there too,
   as the trace in the corner, which falls as it learns and jumps each time
   the regime moves.

   The visitor can move it. A click changes the regime on the spot: the
   inputs flare, the trace spikes, and the network starts over on a problem it
   has not seen. Pointing at a unit shows what it listens to and what listens
   to it — every weight in and out, drawn at its strength, solid where it
   excites and dashed where it inhibits.

   The toolkit section's chart, beside "What I reach for." — the place the
   volatility surface held while it was on the page. It began life as an inner
   chart beside the education head; if the surface ever comes back, that form
   still works: put the canvas right before its head with .section__viz--inner
   and name the head through spec.keepOut ("#neural + .section__head").
   ========================================================================== */

(function () {
  "use strict";

  var V = window.FZViz;
  if (!V) return;

  /* ---------- Tunables ---------------------------------------------------- */

  var SIZES = [7, 10, 8, 5, 2];   // features in, three hidden layers, two regimes out
  var LR = 0.09;                  // learning rate, online
  var SILENT = 4;                 // steps taken quietly per animated one, so the loss moves at watchable speed
  var NOISE = 0.75;               // feature noise around the class means
  var SHIFT_LO = 40, SHIFT_HI = 70;   // samples between regime changes
  var WSCALE = 1.1;               // |weight| that reads as a full-strength connection
  var FWD_T = 0.30;               // seconds for a signal to cross one layer, forward
  var HOLD_T = 0.35;              // seconds the call is held at the output
  var BWD_T = 0.30;               // seconds for the error to cross one layer, back
  var REST_T = 0.45;              // seconds between steps
  var TAIL = 0.11;                // length of a pulse's tail, as a share of its connection
  var EVAL = 24;                  // fresh samples the loss on show is averaged over
  var HN = 60;                    // steps the loss trace remembers
  var PICK = 15;                  // pixels within which a unit answers the pointer
  var PICK_TOUCH = 24;            // …and a fingertip
  var OUT_W = 70;                 // room kept to the right of the outputs for their names

  // Alpha and width of a resting connection, by strength bucket.
  var EA = [0.07, 0.14, 0.23, 0.34];
  var EW = [0.45, 0.60, 0.80, 1.05];
  // Alpha of a travelling pulse, by strength bucket.
  var PA = [0.34, 0.62, 0.95];

  /* The inputs are the thesis's features; the outputs are its two regimes. */
  var IN_NAME = ["KRUSKAL STRESS", "DENSITY", "MAX DEGREE", "MEAN DEGREE",
                 "RETURN SKEW", "RETURN KURTOSIS", "RETURN VARIANCE"];
  var OUT_NAME = ["BULL", "BEAR"];

  /* ---------- State ------------------------------------------------------- */

  var L = SIZES.length;
  var Wt = [], Bs = [];           // Wt[l]: SIZES[l+1] x SIZES[l], row-major; Bs[l]: SIZES[l+1]
  var act = [], delta = [];       // the pass in progress
  var shown = [], target = [], flash = [];   // what the nodes display
  var fact = [], bact = [];       // the connections carrying a visible pulse this pass, per transition
  var px = [], py = [];           // node positions
  var rad = 3;
  var lay = { x: -1, y: -1, w: -1, h: -1 };
  var buckets = [];               // edge lists by tone and strength, rebuilt after every update

  var x = new Float64Array(SIZES[0]);
  var seen = new Float64Array(SIZES[0]);   // the sample on show, kept for the readout
  var mu = new Float64Array(SIZES[0]);
  var y = 0, prob = [0.5, 0.5];
  var untilShift = 0, passLoss = 0;
  var phase = "rest", pt = 0, li = 0;

  // The call on show, and whether it was right: set when the signal arrives.
  var called = -1, right = false, verdict = 0, errMag = 0;

  // The loss trace, oldest first, and which of its points saw a regime move.
  var hv = new Float64Array(HN), hs = new Uint8Array(HN), hn = 0;
  var lossNow = 0.69, shifted = false, jolt = 0;
  var slide = 0;                  // points recorded but not yet scrolled into view

  var PARAMS = 0;

  var hov = null, held = null, hovA = 0;

  var l, k;
  for (l = 0; l < L; l++) {
    act.push(new Float64Array(SIZES[l]));
    delta.push(new Float64Array(SIZES[l]));
    shown.push(new Float64Array(SIZES[l]));
    target.push(new Float64Array(SIZES[l]));
    flash.push(new Float64Array(SIZES[l]));
    px.push(new Float64Array(SIZES[l]));
    py.push(new Float64Array(SIZES[l]));
  }
  for (l = 0; l < L - 1; l++) {
    Wt.push(new Float64Array(SIZES[l + 1] * SIZES[l]));
    Bs.push(new Float64Array(SIZES[l + 1]));
    PARAMS += SIZES[l + 1] * SIZES[l] + SIZES[l + 1];
    fact.push([]);
    bact.push([]);
  }

  function rnd(a, b) { return a + Math.random() * (b - a); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function gauss() {
    var u = 1 - Math.random(), v = Math.random();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(6.283185307 * v);
  }

  /* ---------- Geometry ---------------------------------------------------- */

  /* Beside its head, the way the other charts sit beside theirs, and bounded
     like the tree: the layers are the edge of the thing. The box runs from the
     top of the canvas down to just past the head, which is where the toolkit
     grid starts — and, since it is placed against the head rather than the
     section, the same rule holds wherever the canvas is mounted. */
  function plotRect(env) {
    // On a narrow screen the network is a figure between the grid and the
    // head, not a backdrop beside it. The harness says which.
    if (env.mode === "band") return V.bandRect(env, 1.9);
    var W = env.W, H = env.H;
    var kk = env.keepOut;
    if (!kk || W < 760 || H < 200) return null;
    var xx = kk.x + kk.w + 56;
    var w = Math.min(W - 40 - xx, 520);
    if (w < 240) return null;
    var yy = 12;
    var h = Math.min(kk.y + kk.h + 36 - yy, H - yy - 8);
    if (h < 150) return null;
    return { x: xx, y: yy, w: w, h: h };
  }

  /* Layers evenly across the box, nodes centred in each. The outputs stop
     short of the right edge, which is where their names go. */
  function layout(R) {
    if (R.x === lay.x && R.y === lay.y && R.w === lay.w && R.h === lay.h) return;
    lay.x = R.x; lay.y = R.y; lay.w = R.w; lay.h = R.h;

    var padL = 10, padR = OUT_W, padY = 10;
    var maxN = 0;
    for (var q = 0; q < L; q++) if (SIZES[q] > maxN) maxN = SIZES[q];
    var sp = Math.min((R.h - 2 * padY) / (maxN - 1), 30);
    rad = clamp(sp * 0.17, 1.8, 3.4);

    for (q = 0; q < L; q++) {
      var xl = R.x + padL + (R.w - padL - padR) * q / (L - 1);
      var n = SIZES[q];
      for (var i = 0; i < n; i++) {
        px[q][i] = xl;
        py[q][i] = R.y + R.h / 2 + (i - (n - 1) / 2) * sp;
      }
    }
  }

  /* ---------- The network ------------------------------------------------- */

  function initWeights() {
    for (var q = 0; q < L - 1; q++) {
      var sd = 0.9 / Math.sqrt(SIZES[q]);
      for (var i = 0; i < Wt[q].length; i++) Wt[q][i] = gauss() * sd;
      for (i = 0; i < Bs[q].length; i++) Bs[q][i] = 0;
    }
  }

  /* The data: two regimes, each a direction in feature space, plus noise. A
     new regime is a new direction — what the network knew stops being true. */
  function newRegime() {
    for (var i = 0; i < SIZES[0]; i++) mu[i] = rnd(-1, 1);
    untilShift = Math.round(rnd(SHIFT_LO, SHIFT_HI));
    shifted = true;
  }

  function sampleX() {
    y = Math.random() < 0.5 ? 1 : 0;
    var s = y ? 1 : -1;
    for (var i = 0; i < SIZES[0]; i++) x[i] = s * mu[i] + gauss() * NOISE;
  }

  function forward() {
    act[0].set(x);
    for (var q = 0; q < L - 1; q++) {
      var nin = SIZES[q], nout = SIZES[q + 1], Wl = Wt[q], ain = act[q], aout = act[q + 1];
      for (var j = 0; j < nout; j++) {
        var z = Bs[q][j], row = j * nin;
        for (var i = 0; i < nin; i++) z += Wl[row + i] * ain[i];
        aout[j] = q === L - 2 ? z : Math.tanh(z);
      }
    }
    var o = act[L - 1], m = o[0] > o[1] ? o[0] : o[1];
    var e0 = Math.exp(o[0] - m), e1 = Math.exp(o[1] - m);
    prob[0] = e0 / (e0 + e1);
    prob[1] = e1 / (e0 + e1);
    return -Math.log(prob[y] > 1e-9 ? prob[y] : 1e-9);
  }

  /* The error at every layer, from the weights as they are. The update itself
     is a separate step, because on screen it has to wait for the pass. */
  function backward() {
    delta[L - 1][0] = prob[0] - (y === 0 ? 1 : 0);
    delta[L - 1][1] = prob[1] - (y === 1 ? 1 : 0);
    for (var q = L - 2; q >= 1; q--) {
      var nin = SIZES[q], nout = SIZES[q + 1], Wl = Wt[q];
      for (var i = 0; i < nin; i++) {
        var d = 0;
        for (var j = 0; j < nout; j++) d += Wl[j * nin + i] * delta[q + 1][j];
        var a = act[q][i];
        delta[q][i] = d * (1 - a * a);
      }
    }
  }

  function applyGrads() {
    for (var q = 0; q < L - 1; q++) {
      var nin = SIZES[q], nout = SIZES[q + 1], Wl = Wt[q];
      for (var j = 0; j < nout; j++) {
        var dj = LR * delta[q + 1][j], row = j * nin;
        for (var i = 0; i < nin; i++) Wl[row + i] -= dj * act[q][i];
        Bs[q][j] -= dj;
      }
    }
  }

  function learn() {
    if (--untilShift <= 0) newRegime();
  }

  // One whole step, unseen.
  function quietStep() {
    sampleX();
    forward();
    backward();
    applyGrads();
    learn();
  }

  /* The loss on show: the network as it stands, against a handful of samples
     it has not trained on. Steadier than the loss of the one sample in
     flight, and it answers the moment the regime moves rather than a few
     steps later. It borrows the pass's own scratch, so it is only ever run
     between passes. */
  function evalLoss() {
    var s = 0;
    for (var n = 0; n < EVAL; n++) { sampleX(); s += forward(); }
    return s / EVAL;
  }

  function record() {
    lossNow = evalLoss();
    if (hn === HN) { hv.copyWithin(0, 1); hs.copyWithin(0, 1); hn--; }
    hv[hn] = lossNow;
    hs[hn] = shifted ? 1 : 0;
    hn++;
    slide += 1;
    if (shifted) { jolt = 1; shifted = false; }
  }

  /* Connections sorted into eight paths — two tones by sign, four weights by
     strength — so the resting web costs eight strokes a frame, not two
     hundred. Rebuilt whenever the weights change. */
  function rebucket() {
    buckets.length = 0;
    for (var b = 0; b < 8; b++) buckets.push([]);
    for (var q = 0; q < L - 1; q++) {
      var nin = SIZES[q], nout = SIZES[q + 1], Wl = Wt[q];
      for (var j = 0; j < nout; j++) {
        for (var i = 0; i < nin; i++) {
          var w = Wl[j * nin + i];
          var s = Math.abs(w) / WSCALE;
          if (s > 0.999) s = 0.999;
          buckets[(w < 0 ? 4 : 0) + ((s * 4) | 0)].push(q, i, j);
        }
      }
    }
  }

  /* ---------- The pass on show -------------------------------------------- */

  function norm(q, v) {
    if (q === 0) return clamp((v / 2 + 1) / 2, 0, 1);      // a feature
    if (q === L - 1) return v;                             // a probability
    return (v + 1) / 2;                                    // a tanh unit
  }

  // The signal on one connection: activation times weight going forward,
  // error times weight coming back.
  function sig(q, i, j, back) {
    var w = Wt[q][j * SIZES[q] + i];
    return back ? Math.abs(delta[q + 1][j] * w) : Math.abs(act[q][i] * w);
  }

  /* Which connections carry a visible pulse across one transition: for every
     unit of the far layer, those carrying at least half of the strongest
     signal into it (forward) or out of it (back) — two or three each, as a
     rule. A wave over the paths that matter, not a flash of everything; each
     pulse graded against the strongest signal of the whole layer. */
  function select(q, back) {
    var nin = SIZES[q], nout = SIZES[q + 1];
    var out = [], mx = 1e-9, i, j, s;
    for (j = 0; j < nout; j++) {
      for (i = 0; i < nin; i++) { s = sig(q, i, j, back); if (s > mx) mx = s; }
    }
    for (j = 0; j < nout; j++) {
      var m = 1e-9;
      for (i = 0; i < nin; i++) { s = sig(q, i, j, back); if (s > m) m = s; }
      for (i = 0; i < nin; i++) {
        s = sig(q, i, j, back);
        if (s < 0.55 * m) continue;
        var a = s / mx;
        out.push(i, j, a < 0.4 ? 0 : a < 0.7 ? 1 : 2);
      }
    }
    return out;
  }

  function beginPass() {
    sampleX();
    passLoss = forward();
    backward();
    for (var q = 0; q < L - 1; q++) {
      fact[q] = select(q, false);
      bact[q] = select(q, true);
    }
    // How much there is to send back: zero for a call that was right and
    // certain, one for a call that was certain and wrong.
    errMag = Math.abs(delta[L - 1][0]);
    seen.set(x);
    called = -1;
    arrive(0);
  }

  // The signal reaches layer q: its units take the sample's activations.
  function arrive(q) {
    var src = q === L - 1 ? prob : act[q];
    for (var i = 0; i < SIZES[q]; i++) target[q][i] = norm(q, src[i]);
    if (q === L - 1) {
      called = prob[0] >= prob[1] ? 0 : 1;
      right = called === y;
      verdict = 1;
    }
  }

  // The error reaches layer q, as loud as it is.
  function flashLayer(q) {
    var f = 0.22 + 0.78 * errMag;
    for (var i = 0; i < SIZES[q]; i++) flash[q][i] = f;
  }

  /* The weights move, and then move a few more times out of sight. The trace
     gets a point for every one of those steps, so it reads as a curve. */
  function endPass() {
    applyGrads();
    learn();
    record();
    for (var s = 0; s < SILENT; s++) { quietStep(); record(); }
    rebucket();
  }

  function settle(dt, reduced) {
    var ke = reduced ? 1 : 1 - Math.exp(-dt * 9);
    var kf = reduced ? 0 : Math.exp(-dt * 3.2);
    for (var q = 0; q < L; q++) {
      for (var i = 0; i < SIZES[q]; i++) {
        shown[q][i] += (target[q][i] - shown[q][i]) * ke;
        flash[q][i] *= kf;
      }
    }
    // The trace is a ticker: what was just recorded scrolls in from the right.
    slide = reduced ? 0 : Math.max(0, slide - dt * Math.max(1.7, slide * 1.3));
    if (!reduced) {
      jolt *= Math.exp(-dt * 0.9);
      // The verdict stays up through the backward pass and goes with it.
      if (phase === "rest") verdict *= Math.exp(-dt * 5);
    }
  }

  /* ---------- Pointer ----------------------------------------------------- */

  // The unit nearest a point, if one is within reach of it. A fingertip is
  // given more room than a cursor.
  function unitAt(x, y, touch) {
    var reach = touch ? PICK_TOUCH : PICK, bd = reach * reach, best = null;
    for (var q = 0; q < L; q++) {
      for (var i = 0; i < SIZES[q]; i++) {
        var dx = px[q][i] - x, dy = py[q][i] - y, d = dx * dx + dy * dy;
        if (d < bd) { bd = d; best = { q: q, i: i }; }
      }
    }
    return best;
  }

  function point(env) {
    var P = env.pointer;
    var best = P.hot ? unitAt(P.rx, P.ry, P.touch) : null;
    // The same unit is the same reading: keep the object, so nothing restarts.
    if (best && held && best.q === held.q && best.i === held.i) best = held;
    hov = best;
    if (hov) held = hov;
    hovA += ((hov ? 1 : 0) - hovA) * (1 - Math.exp(-env.dt * 12));
    if (!hov && hovA < 0.01) { hovA = 0; held = null; }
  }

  /* ---------- Draw -------------------------------------------------------- */

  /* The pulses crossing one transition: a bead of light with a tail on each
     of the selected connections, as bright as the signal it carries.
     Backward runs the other way. Three strength buckets, a stroke and a fill
     each; `gain` scales the lot, which is how a small error stays quiet. */
  function pulses(env, q, u, back, tone, gain) {
    var ctx = env.ctx;
    var boost = env.light ? 1.4 : 1;
    var list = back ? bact[q] : fact[q];
    var u0 = u - TAIL;
    if (u0 < 0) u0 = 0;

    for (var b = 0; b < 3; b++) {
      var n, i, j, x0, y0, x1, y1, bx, by;
      ctx.strokeStyle = env.rgba(tone, PA[b] * 0.6 * boost * gain);
      ctx.lineWidth = 1 + b * 0.3;
      ctx.beginPath();
      for (n = 0; n < list.length; n += 3) {
        if (list[n + 2] !== b) continue;
        i = list[n]; j = list[n + 1];
        if (back) { x0 = px[q + 1][j]; y0 = py[q + 1][j]; x1 = px[q][i]; y1 = py[q][i]; }
        else      { x0 = px[q][i];     y0 = py[q][i];     x1 = px[q + 1][j]; y1 = py[q + 1][j]; }
        ctx.moveTo(x0 + (x1 - x0) * u0, y0 + (y1 - y0) * u0);
        ctx.lineTo(x0 + (x1 - x0) * u,  y0 + (y1 - y0) * u);
      }
      ctx.stroke();

      ctx.fillStyle = env.rgba(back || env.light ? tone : "ink", Math.min(1, PA[b] * boost * gain * 1.1));
      ctx.beginPath();
      for (n = 0; n < list.length; n += 3) {
        if (list[n + 2] !== b) continue;
        i = list[n]; j = list[n + 1];
        if (back) { x0 = px[q + 1][j]; y0 = py[q + 1][j]; x1 = px[q][i]; y1 = py[q][i]; }
        else      { x0 = px[q][i];     y0 = py[q][i];     x1 = px[q + 1][j]; y1 = py[q + 1][j]; }
        bx = x0 + (x1 - x0) * u; by = y0 + (y1 - y0) * u;
        if (b) env.glow(tone, bx, by, 4 + 3 * b, 0.55 * PA[b] * gain);
        ctx.moveTo(bx + 1.6, by);
        ctx.arc(bx, by, 1.4 + b * 0.25, 0, 6.2832);
      }
      ctx.fill();
    }
  }

  /* One unit's wiring: every weight into it and every weight out of it, at
     its own strength. Solid excites, dashed inhibits. */
  function wiring(env, h, a) {
    var ctx = env.ctx;
    var boost = env.light ? 1.3 : 1;
    var q = h.q, i = h.i, n, w, s, side;

    for (side = 0; side < 2; side++) {
      var ql = side ? q : q - 1;            // the transition this side crosses
      if (ql < 0 || ql > L - 2) continue;
      var count = side ? SIZES[q + 1] : SIZES[q - 1];
      for (n = 0; n < count; n++) {
        w = side ? Wt[ql][n * SIZES[q] + i] : Wt[ql][i * SIZES[q - 1] + n];
        s = Math.abs(w) / WSCALE;
        if (s > 1) s = 1;
        ctx.setLineDash(w < 0 ? [3, 3] : []);
        ctx.strokeStyle = env.rgba(env.light ? "accent-hi" : "ink", (0.14 + 0.72 * s) * a * boost);
        ctx.lineWidth = 0.6 + 1.9 * s;
        ctx.beginPath();
        ctx.moveTo(px[q][i], py[q][i]);
        ctx.lineTo(side ? px[q + 1][n] : px[q - 1][n], side ? py[q + 1][n] : py[q - 1][n]);
        ctx.stroke();
      }
    }
    ctx.setLineDash([]);
  }

  /* The loss, as far back as the trace remembers: falling while the network
     learns, and standing straight up wherever the regime moved. */
  function trace(env, bx, by, bw, bh) {
    var ctx = env.ctx;
    var boost = env.light ? 1.35 : 1;
    var a = V.smooth((env.intro - 0.45) / 0.5);
    if (hn < 1) return;
    var i, top = 1.0;
    for (i = 0; i < hn; i++) if (hv[i] > top) top = hv[i];
    var step = bw / (HN - 1);
    // The newest point in view, which is a fraction of the way between two
    // recorded ones while the ticker is still scrolling.
    var vis = hn - 1 - slide;
    if (vis < 0) vis = 0;
    var last = Math.floor(vis), fr = vis - last;
    var head = last + 1 < hn ? hv[last] + (hv[last + 1] - hv[last]) * fr : hv[last];
    function X(n) { return bx + bw - (vis - n) * step; }
    function Y(v) { return by + bh - (v / top) * (bh - 3); }

    ctx.save();
    ctx.strokeStyle = env.rgba("muted", 0.26 * a * boost);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(bx, by + bh + 0.5);
    ctx.lineTo(bx + bw, by + bh + 0.5);
    ctx.stroke();

    ctx.save();
    ctx.beginPath();
    ctx.rect(bx, by - 1, bw + 3, bh + 3);
    ctx.clip();

    // Where the regime moved.
    ctx.strokeStyle = env.rgba("bear", 0.62 * a * boost);
    ctx.beginPath();
    for (i = 0; i <= last; i++) {
      if (!hs[i]) continue;
      ctx.moveTo(X(i), by + bh);
      ctx.lineTo(X(i), by + 2);
    }
    ctx.stroke();

    /* Under the curve, down to the baseline. It is laid from the very first
       frame — before the trace has faded in, as a sliver beneath the head
       with no curve yet to be under — because the first gradient-filled
       shape a page draws costs the GPU a shader, and for a visitor who lands
       straight on this section on a narrow screen this is the first: nothing
       else in view has drawn one. Better that is paid while the chart is
       still drawing itself in than as a dropped beat in the middle of the
       first pass, which is where it used to land. The sliver is a slope and
       not a box, so that it is the same kind of shape the curve will be. */
    var g = ctx.createLinearGradient(0, by, 0, by + bh);
    g.addColorStop(0, env.rgba("accent", 0.26 * a * boost));
    g.addColorStop(1, env.rgba("accent", 0));
    var x0 = Math.min(X(0), bx + bw - 1);
    ctx.beginPath();
    ctx.moveTo(x0, by + bh);
    if (vis > 0) for (i = 0; i <= last; i++) ctx.lineTo(X(i), Y(hv[i]));
    ctx.lineTo(bx + bw, Y(head));
    ctx.lineTo(bx + bw, by + bh);
    ctx.closePath();
    ctx.fillStyle = g;
    ctx.fill();

    if (vis > 0) {
      ctx.beginPath();
      ctx.moveTo(X(0), Y(hv[0]));
      for (i = 1; i <= last; i++) ctx.lineTo(X(i), Y(hv[i]));
      ctx.lineTo(bx + bw, Y(head));
      ctx.strokeStyle = env.rgba("accent-hi", 0.85 * a * boost);
      ctx.lineWidth = 1.2;
      ctx.lineJoin = "round";
      ctx.stroke();
    }
    ctx.restore();

    var ex = bx + bw, ey = Y(head);
    env.add();
    env.glow(jolt > 0.3 ? "bear" : "accent-hi", ex, ey, 9, 0.7 * a);
    env.norm();
    ctx.fillStyle = env.rgba(env.light ? "accent-hi" : "ink", 0.95 * a);
    ctx.beginPath();
    ctx.arc(ex, ey, 1.8, 0, 6.2832);
    ctx.fill();

    V.setFont(ctx, 8, 500);
    V.setTrack(ctx, 0.9);
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = env.rgba("muted", 0.8 * a * boost);
    ctx.fillText("LOSS", bx, by - 5);
    ctx.textAlign = "right";
    ctx.fillStyle = env.rgba(jolt > 0.3 ? "bear" : "ink-2", 0.9 * a);
    ctx.fillText(head.toFixed(2), bx + bw + 1, by - 5);
    V.setTrack(ctx, 0);
    ctx.restore();
  }

  function draw(env, R) {
    var ctx = env.ctx;
    // Deep navy on white needs more alpha than pale blue on near-black.
    var boost = env.light ? 1.4 : 1;
    var q, i, b;

    /* The intro: the network is laid in from its inputs, the way a signal
       crosses it. */
    var open = V.smooth(env.intro / 0.9);
    var hn2 = hovA > 0.02 ? held : null;
    var back = 1 - 0.5 * hovA;       // the web steps back while one unit is read

    ctx.save();
    if (open < 1) {
      ctx.beginPath();
      ctx.rect(R.x - 12, R.y - 12, (R.w + 24) * open, R.h + 24);
      ctx.clip();
    }

    /* --- the resting web: every connection, by sign and strength ----------- */
    env.add();
    for (b = 0; b < 8; b++) {
      var list = buckets[b];
      if (!list || !list.length) continue;
      ctx.strokeStyle = env.rgba(b < 4 ? "accent" : "accent-2", EA[b & 3] * boost * back);
      ctx.lineWidth = EW[b & 3];
      ctx.beginPath();
      for (i = 0; i < list.length; i += 3) {
        var ql = list[i], a = list[i + 1], c = list[i + 2];
        ctx.moveTo(px[ql][a], py[ql][a]);
        ctx.lineTo(px[ql + 1][c], py[ql + 1][c]);
      }
      ctx.stroke();
    }

    if (hn2) wiring(env, hn2, hovA);

    /* --- the pass in flight --------------------------------------------- */
    if (phase === "fwd") pulses(env, li, pt / FWD_T, false, "accent-hi", 1);
    if (phase === "bwd") pulses(env, li, pt / BWD_T, true, "bear", 0.3 + 0.7 * errMag);

    /* --- units: a ring, lit by activation, flaring when the error lands ---- */
    for (q = 0; q < L; q++) {
      var r = rad + (q === L - 1 ? 1 : 0);
      for (i = 0; i < SIZES[q]; i++) {
        var fl = flash[q][i], on = shown[q][i];
        var ux = px[q][i], uy = py[q][i];
        // A regime change arrives through the inputs.
        var hit = q === 0 ? jolt * jolt : 0;
        if (on > 0.08) env.glow("accent-hi", ux, uy, r * (2.4 + 2.6 * on), 0.46 * on);
        if (fl > 0.04) env.glow("bear", ux, uy, r * 4.6, 0.6 * fl);
        if (hit > 0.04) env.glow("bear", ux, uy, r * 5.5, 0.7 * hit);
        ctx.beginPath();
        ctx.arc(ux, uy, r + fl * 1.6, 0, 6.2832);
        ctx.fillStyle = env.rgba("accent-hi", (0.10 + 0.78 * on) * boost);
        ctx.fill();
        ctx.strokeStyle = fl > 0.3 || hit > 0.3
          ? env.rgba("bear", Math.min(1, (0.5 + 0.5 * Math.max(fl, hit)) * boost))
          : env.rgba("accent", (0.46 + fl * 0.5) * boost);
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }

    if (hn2) {
      ctx.strokeStyle = env.rgba("accent-hi", 0.9 * hovA * boost);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(px[hn2.q][hn2.i], py[hn2.q][hn2.i], rad + 5, 0, 6.2832);
      ctx.stroke();
    }
    env.norm();

    /* --- the two regimes, named, with what the network gives each ---------- */
    var o = L - 1;
    V.setFont(ctx, 8, 500);
    V.setTrack(ctx, 0.9);
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    for (i = 0; i < 2; i++) {
      var ox = px[o][i] + rad + 9, oy = py[o][i];
      var mine = called === i ? verdict : 0;
      ctx.fillStyle = env.rgba(mine > 0.5 ? (env.light ? "accent-hi" : "ink") : "ink-2",
                               (0.6 + 0.38 * mine) * (env.light ? 1 : 0.95));
      ctx.fillText(OUT_NAME[i], ox, oy + 1);
      var tw = ctx.measureText(OUT_NAME[i]).width;

      // Its probability, as a bar under the name.
      ctx.fillStyle = env.rgba("muted", 0.26 * boost);
      ctx.fillRect(ox, oy + 5, 34, 1.5);
      ctx.fillStyle = env.rgba("accent-hi", 0.9 * boost);
      ctx.fillRect(ox, oy + 5, 34 * clamp(shown[o][i], 0, 1), 1.5);

      // Whether the call was right: a tick, or a cross in the loss colour.
      if (mine > 0.03) {
        var mx = ox + tw + 7, my = oy - 2;
        ctx.strokeStyle = env.rgba(right ? "accent-hi" : "bear", Math.min(1, mine * boost));
        ctx.lineWidth = 1.4;
        ctx.lineCap = "round";
        ctx.beginPath();
        if (right) {
          ctx.moveTo(mx, my); ctx.lineTo(mx + 2.4, my + 2.6); ctx.lineTo(mx + 6.6, my - 3);
        } else {
          ctx.moveTo(mx, my - 3); ctx.lineTo(mx + 5.6, my + 2.6);
          ctx.moveTo(mx + 5.6, my - 3); ctx.lineTo(mx, my + 2.6);
        }
        ctx.stroke();
        ctx.lineCap = "butt";
      }
    }
    V.setTrack(ctx, 0);
    ctx.restore();

    /* Keep the network off the copy. Measured against the real text box, so it
       genuinely is not there rather than being washed out behind it. */
    V.softErase(ctx, env.keepOut, 12, 54);

    /* The output layer is two units against a middle that is ten tall, so
       the box has two empty corners on the right: the caption takes the
       upper one and the loss trace the lower. */
    var band = env.mode === "band";
    var hint = V.hint(env, "INSPECT A UNIT", "SHIFT THE REGIME");
    if (band) {
      // The readout takes this corner while a unit is in hand. The loss is a
      // number on show the whole time, so this caption keeps the word that
      // says what kind of number it is even where the others are cut to a
      // line.
      V.hud(env, R.x + R.w, R.y + 7, "NEURAL NETWORK", "SIMULATED", hint, "right", false, 1 - hovA);
    } else {
      V.hud(env, R.x + R.w, R.y + 12,
        "NEURAL NETWORK",
        "SIMULATED  ·  " + (jolt > 0.3 ? "REGIME SHIFT" : PARAMS + " PARAMETERS"),
        hint,
        "right");
    }
    var tw2 = band ? Math.min(74, R.w * 0.24) : 104, th2 = band ? 20 : 30;
    trace(env, R.x + R.w - tw2, R.y + R.h - th2 - 4, tw2, th2);

    /* --- the unit in hand -------------------------------------------------- */
    if (hn2) {
      var name, what, v = shown[hn2.q][hn2.i];
      if (hn2.q === 0) {
        name = IN_NAME[hn2.i];
        what = "INPUT  " + (seen[hn2.i] >= 0 ? "+" : "−") + Math.abs(seen[hn2.i]).toFixed(2);
      } else if (hn2.q === L - 1) {
        name = OUT_NAME[hn2.i];
        what = "PROBABILITY  " + v.toFixed(2);
      } else {
        name = "HIDDEN " + hn2.q + "  ·  UNIT " + (hn2.i + 1);
        var av = v * 2 - 1;
        what = "TANH  " + (av >= 0 ? "+" : "−") + Math.abs(av).toFixed(2);
      }
      /* Pinned, not hung beside the unit: a plate at the unit would sit on
         the very wiring it is there to explain. It goes in the right-hand
         column, between the caption and the outputs — or, if the box is too
         short to have that gap, beside the unit after all. */
      var ty = R.y + (band ? -2 : 52);
      if (band || py[o][0] - 12 - ty > 42) {
        V.tip(env, R.x + R.w, ty, [name, what], hovA, "accent", { corner: "tr" });
      } else {
        V.tip(env, px[hn2.q][hn2.i], py[hn2.q][hn2.i], [name, what], hovA, "accent");
      }
    }
  }

  /* ---------- Spec -------------------------------------------------------- */

  V.mount("neural", {
    seed: function (env) {
      initWeights();
      newRegime();
      shifted = false;
      hn = 0; jolt = 0; slide = 0;
      lay.x = -1;
      phase = "rest";
      pt = 0;
      called = -1; verdict = 0; errMag = 0;
      hov = held = null; hovA = 0;
      for (var q = 0; q < L; q++) {
        shown[q].fill(0);
        target[q].fill(0);
        flash[q].fill(0);
      }
      /* One settled frame under reduced motion: a network that has learned,
         showing one sample, with the trace of how it got there. Otherwise the
         untrained network showing one, so the units are not empty until the
         first pass. */
      record();
      if (env.reduced) {
        // Short of the first regime change, so the still frame is of a
        // network that has learned what it was shown.
        for (var s = 0; s < SHIFT_LO - 4; s++) { quietStep(); record(); }
        jolt = 0;
      }
      slide = 0;
      sampleX();
      forward();
      seen.set(x);
      for (q = 0; q < L; q++) {
        arrive(q);
        shown[q].set(target[q]);
      }
      if (!env.reduced) { called = -1; verdict = 0; }
      rebucket();
    },

    frame: function (env) {
      var R = plotRect(env);
      env.hot = R ? { x: R.x - 12, y: R.y - 6, w: R.w + 24, h: R.h + 12 } : null;
      if (!R) return;            // no room to draw is no reason to train
      layout(R);

      var dt = env.dt;

      // Training waits for the visitor: the first thing they see it do is
      // not know the answer.
      if (!env.reduced && env.intro > 0) {
        pt += dt;
        if (phase === "rest" && pt >= REST_T) {
          beginPass();
          phase = "fwd"; li = 0; pt = 0;
        } else if (phase === "fwd" && pt >= FWD_T) {
          arrive(++li);
          pt = 0;
          if (li >= L - 1) phase = "hold";
        } else if (phase === "hold" && pt >= HOLD_T) {
          phase = "bwd"; li = L - 2; pt = 0;
        } else if (phase === "bwd" && pt >= BWD_T) {
          flashLayer(li--);
          pt = 0;
          if (li < 0) { endPass(); phase = "rest"; }
        }
      }

      settle(dt, env.reduced);
      point(env);
      draw(env, R);
    },

    /* A click moves the regime now. The pass in flight was about a world that
       has just stopped existing, so it is dropped, and the loss is taken
       again straight away — which is the spike. A finger cannot hover, so on
       a touch screen a tap on a unit reads it instead, and a tap anywhere
       else is the click. */
    press: function (env, x, y) {
      if (env.pointer.touch && unitAt(x, y, true)) return;
      newRegime();
      phase = "rest";
      pt = REST_T * 0.4;
      called = -1;
      record();
    }
  });
})();
