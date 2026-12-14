/* =============================================================================
   Building background: the pipeline, as a Sankey — with the validation nodes
   drawn as the matrices of checks they are.

   Records enter from four sources on the left, pass through two validation
   matrices, flow on to reconciliation, rebalancing and analytics, and out to
   the dashboard, the advisor email and the trade file; what fails validation
   is diverted, thin, to an exceptions queue and on to review. Widths are
   volumes, and the volumes drift, so the whole diagram breathes.

   The workflow is the animation. A current runs through every ribbon all the
   time, because a pipeline is never actually idle, and every couple of
   seconds a batch enters and is carried through on it as a stream of packets.
   When it reaches a validation matrix the checks run cell by cell behind a
   scan line, a few fail and are flagged, and the batch splits — the passes
   on, the failures off to the queue. Batches overlap, so several stages run
   at once, which is what a pipeline is.

   The exceptions path is the one place the diagram leaves the page's blue.
   Failed checks, the ribbons that carry them and the queue they land in are
   drawn in the loss colour, so the part of the system that exists to be
   looked at is the part the eye goes to.

   It can be read and it can be loaded. Pointing at a node or a ribbon lights
   its lineage — everything upstream that feeds it and everything downstream
   that depends on it — and names the stages. A click sends a batch. A click
   on a validation matrix sends it bad data instead: the fail rate jumps, the
   matrix fills with flags, and the exceptions ribbon swells with what the
   checks caught, at the expense of everything downstream, until it has
   washed through.
   ========================================================================== */

(function () {
  "use strict";

  var V = window.FZViz;
  if (!V) return;

  /* ---------- Tunables ---------------------------------------------------- */

  var BATCH_T = 2.2;     // seconds between batches entering
  var S0 = 0.9;          // seconds: sources to validation
  var SC = 0.6;          // seconds: the scan
  var S1 = 0.9;          // seconds: validation to processing
  var S2 = 0.9;          // seconds: processing to outputs
  var TOTAL = S0 + SC + S1 + S2;
  var PD = 0.34;         // packets per unit of volume
  var SPREAD = 0.3;      // how far a batch strings out along a link, as a share of it
  var MAXP = 16;         // packets per link, at most
  var CELL = 6;          // matrix cell pitch, px — smaller reads as a dotted bar, not a grid
  var MAXR = 40;         // matrix rows, at most
  var BAR = 4;           // node bar width, px
  var MW = 4 * CELL - 1.5;   // matrix node width: four checks across
  var FLOW = 30;         // px/sec the standing current runs at
  var LANES = 4;         // lanes of current in the widest ribbon
  var SPIKE = 0.30;      // what a batch of bad data adds to the fail rate
  var SPIKE_T = 4.5;     // seconds it takes to wash through

  /* The pipeline. The comment beside each node is what it stands for, and is
     documentation, as it always was. The name is what the visitor reads when
     they point at the diagram, and it is generic on purpose: the words the
     section's own copy uses for these systems — validation, reconciliation,
     automation, analytics, reporting, decisions, review — and nothing more
     specific than the copy is. Change a name here and the chart follows;
     change it with the copy, not ahead of it. */
  var NODES = [
    { c: 0, name: "SOURCE A" },                  // holdings
    { c: 0, name: "SOURCE B" },                  // benchmarks
    { c: 0, name: "SOURCE C" },                  // prices
    { c: 0, name: "SOURCE D" },                  // corporate actions
    { c: 1, name: "VALIDATE", matrix: true },    // validate
    { c: 1, name: "VALIDATE", matrix: true },    // validate
    { c: 2, name: "RECONCILE" },                 // reconcile
    { c: 2, name: "AUTOMATE" },                  // rebalance
    { c: 2, name: "ANALYTICS" },                 // analytics
    { c: 2, name: "EXCEPTIONS" },                // exceptions
    { c: 3, name: "REPORTING" },                 // dashboard
    { c: 3, name: "DECISIONS" },                 // email
    { c: 3, name: "WORKFLOWS" },                 // trades
    { c: 3, name: "REVIEW" }                     // review
  ];
  var STAGE = ["SOURCES", "CHECKS", "PROCESS", "OUTPUTS"];
  var EXC = 9;           // the exceptions queue
  var REVIEW = 13;       // …and where it drains to
  // Whose name is put down first where two would collide: what the pipeline
  // does, then what it takes in, then what it hands out, then the checks.
  var LABEL_ORDER = [6, 7, 8, 9, 0, 1, 2, 3, 10, 11, 12, 13, 4, 5];

  // [source, target, base volume], grouped by source, targets ascending, so
  // the ports stack without crossing on either side.
  var LINKS = [
    [0, 4, 30], [1, 4, 26], [2, 5, 34], [3, 5, 12],
    [4, 6, 32], [4, 7, 21], [4, EXC, 3],
    [5, 7, 14], [5, 8, 30], [5, EXC, 2],
    [6, 10, 20], [6, 11, 12],
    [7, 11, 10], [7, 12, 25],
    [8, 10, 18], [8, 11, 12],
    [EXC, 13, 5]
  ];

  /* ---------- State ------------------------------------------------------- */

  var NN = NODES.length, NL = LINKS.length;
  var vol = new Float64Array(NL), raw = new Float64Array(NL);
  var lw = new Float64Array(NL), lp = new Float64Array(NL);
  var lx0 = new Float64Array(NL), ly0 = new Float64Array(NL);
  var lx1 = new Float64Array(NL), ly1 = new Float64Array(NL), lth = new Float64Array(NL);
  var pph = new Float64Array(NL * MAXP), plat = new Float64Array(NL * MAXP);
  var fph = new Float64Array(NL * LANES);
  var nin = new Float64Array(NN), nout = new Float64Array(NN), val = new Float64Array(NN);
  var nx = new Float64Array(NN), ny = new Float64Array(NN), nh = new Float64Array(NN), nw = new Float64Array(NN);
  var outOff = new Float64Array(NN), inOff = new Float64Array(NN);
  var flash = new Float64Array(NN);
  var mat = [
    { scanAt: -1e9, fail: new Uint8Array(MAXR * 4) },
    { scanAt: -1e9, fail: new Uint8Array(MAXR * 4) }
  ];
  var spike = [0, 0];    // bad data working its way through each matrix, 0..1
  var batches = [];
  var nextBatch = 0;
  var pt = [0, 0], pt2 = [0, 0], dots = [];

  /* What the pointer is on: 0 for nothing, i + 1 for node i, -(r + 1) for link
     r. `held` is the last thing it was on, kept so the highlight can fade out
     of something rather than out of nothing. */
  var focus = 0, held = 0, focK = 0;
  var hiN = new Uint8Array(NN), hiL = new Uint8Array(NL);

  /* Index the DAG once. Responsive resizes then reuse the same graph, and the
     per-frame volume pass stays linear without allocating temporary arrays. */
  var outLinks = new Array(NN), inLinks = new Array(NN), hasIn = new Uint8Array(NN), NC = 0;
  var ni, lr;
  for (ni = 0; ni < NN; ni++) {
    outLinks[ni] = [];
    inLinks[ni] = [];
    if (NODES[ni].c + 1 > NC) NC = NODES[ni].c + 1;
  }
  for (lr = 0; lr < NL; lr++) {
    outLinks[LINKS[lr][0]].push(lr);
    inLinks[LINKS[lr][1]].push(lr);
    hasIn[LINKS[lr][1]] = 1;
  }

  function rnd(a, b) { return a + Math.random() * (b - a); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function isExc(r) { return LINKS[r][1] === EXC || LINKS[r][0] === EXC; }

  // Share of checks failing at matrix m: drifts between two and eight percent,
  // and for a few seconds after bad data arrives it is a great deal more.
  function failRate(m, t) {
    return 0.05 + 0.03 * Math.sin(t * 0.11 + m * 2.1) + SPIKE * spike[m];
  }

  /* ---------- Geometry ---------------------------------------------------- */

  /* Beside the head, bounded like the tree and the network: the outputs are
     the right edge of the thing, so the box stays inside the canvas. It runs
     from the top of the section to just past the head, above the cards, with
     a line of room over it for the stage names and under it for the caption. */
  function plotRect(env) {
    // On a narrow screen the pipeline is a figure above the copy, not a
    // backdrop beside it. The harness says which; the caption gets a strip
    // along the bottom of the band.
    if (env.mode === "band") {
      var b = V.bandRect(env, 1.6);
      b.h -= 18;
      return b;
    }
    var W = env.W, H = env.H;
    if (W < 760 || H < 260) return null;
    var k = env.keepOut;
    var edge = k ? k.x + k.w : W * 0.62;
    var x = Math.max(W * 0.54, edge + 56);
    var w = Math.min(W - 40 - x, 620);
    if (w < 240) return null;
    var y = 34;
    var bottom = k ? k.y + k.h + 40 : H * 0.3;
    var h = Math.min(bottom - y, w / 1.3, 360);
    if (h < 150) return null;
    return { x: x, y: y, w: w, h: h };
  }

  /* ---------- Layout ------------------------------------------------------ */

  /* Raw link weights breathe independently, then volume moves through the DAG
     column by column. Every internal node sends on exactly what it receives. */
  function updateVolumes(t) {
    var i, r, c, j, L, outs, v;

    for (r = 0; r < NL; r++) {
      L = LINKS[r];
      v = L[2] * (1 + 0.18 * Math.sin(t * lw[r] + lp[r]));
      // The exceptions carry the fail rate, not a drift of their own.
      if (L[1] === EXC) v = L[2] * failRate(L[0] - 4, t) / 0.05;
      raw[r] = v;
    }

    /* Treat each node's incoming volume as its outgoing budget. Raw weights
       still control the animated split; the final link takes the remainder
       so floating-point rounding cannot leave a hairline gap at the node. */
    vol.fill(0); nin.fill(0); nout.fill(0);
    for (c = 0; c < NC; c++) {
      for (i = 0; i < NN; i++) {
        if (NODES[i].c !== c) continue;
        outs = outLinks[i];
        if (!outs.length) continue;

        var weight = 0;
        for (j = 0; j < outs.length; j++) weight += raw[outs[j]];
        if (!(weight > 0)) continue;

        var available = hasIn[i] ? nin[i] : weight;
        var remaining = available;
        for (j = 0; j < outs.length; j++) {
          r = outs[j];
          L = LINKS[r];
          v = j === outs.length - 1 ? remaining : available * raw[r] / weight;
          remaining -= v;
          vol[r] = v;
          nout[i] += v;
          nin[L[1]] += v;
        }
      }
    }
  }

  /* A Sankey every frame: node heights use one common scale, nodes remain
     centred in their columns, and ports retain the documented link order. */
  function layout(R, t) {
    var i, r, c, L;

    updateVolumes(t);

    for (i = 0; i < NN; i++) val[i] = nin[i] > nout[i] ? nin[i] : nout[i];

    var gap = clamp(R.h * 0.06, 6, 18);
    var scale = 1e9, total, n;
    for (c = 0; c < NC; c++) {
      total = 0; n = 0;
      for (i = 0; i < NN; i++) if (NODES[i].c === c) { total += val[i]; n++; }
      if (!n) continue;
      var s = (R.h - gap * (n - 1)) / total;
      if (s < scale) scale = s;
    }

    var columnSpan = NC > 1 ? NC - 1 : 1;
    for (c = 0; c < NC; c++) {
      total = 0; n = 0;
      for (i = 0; i < NN; i++) if (NODES[i].c === c) { total += val[i]; n++; }
      if (!n) continue;
      var y = R.y + (R.h - (total * scale + gap * (n - 1))) / 2;
      var x = R.x + (R.w - BAR) * c / columnSpan;
      if (c === 1) x -= (MW - BAR) / 2;
      for (i = 0; i < NN; i++) {
        if (NODES[i].c !== c) continue;
        nx[i] = x;
        ny[i] = y;
        nh[i] = val[i] * scale;
        nw[i] = NODES[i].matrix ? MW : BAR;
        y += nh[i] + gap;
      }
    }

    outOff.fill(0); inOff.fill(0);
    for (r = 0; r < NL; r++) {
      L = LINKS[r];
      var th = vol[r] * scale;
      lx0[r] = nx[L[0]] + nw[L[0]];
      ly0[r] = ny[L[0]] + outOff[L[0]];
      lx1[r] = nx[L[1]];
      ly1[r] = ny[L[1]] + inOff[L[1]];
      lth[r] = th;
      outOff[L[0]] += th;
      inOff[L[1]] += th;
    }
  }

  /* A point on link r: u along it, f across it. The two edges of a ribbon
     are the same cubic shifted by the thickness, so across is a plain offset. */
  function along(r, u, f, out) {
    var v = 1 - u, cx = (lx0[r] + lx1[r]) / 2;
    var a = v * v * v, b = 3 * v * v * u, c = 3 * v * u * u, d = u * u * u;
    out[0] = a * lx0[r] + (b + c) * cx + d * lx1[r];
    out[1] = (a + b) * ly0[r] + (c + d) * ly1[r] + f * lth[r];
    return out;
  }

  /* ---------- The workflow ------------------------------------------------ */

  function scanOne(m, at) {
    var M = mat[m], rate = failRate(m, at);
    M.scanAt = at;
    for (var k = 0; k < M.fail.length; k++) M.fail[k] = Math.random() < rate ? 1 : 0;
  }

  function scan(at) { scanOne(0, at); scanOne(1, at); }

  function flashColumn(c) {
    for (var i = 0; i < NN; i++) if (NODES[i].c === c) flash[i] = 1;
  }

  function send(t) {
    batches.push({ t0: t, fired: 0 });
    nextBatch = t + BATCH_T;
    flashColumn(0);
  }

  function advance(t, dt) {
    if (t >= nextBatch) send(t);
    for (var k = batches.length - 1; k >= 0; k--) {
      var b = batches[k], a = t - b.t0;
      if (b.fired < 1 && a >= S0) { scan(b.t0 + S0); flashColumn(1); b.fired = 1; }
      if (b.fired < 2 && a >= S0 + SC + S1) { flashColumn(2); b.fired = 2; }
      if (b.fired < 3 && a >= TOTAL) { flashColumn(3); b.fired = 3; batches.splice(k, 1); }
    }
    var kf = Math.exp(-dt * 3), ks = Math.exp(-dt / SPIKE_T);
    for (var i = 0; i < NN; i++) flash[i] *= kf;
    spike[0] *= ks; spike[1] *= ks;
  }

  /* ---------- Pointer ----------------------------------------------------- */

  function hitNode(px, py) {
    for (var i = 0; i < NN; i++) {
      var pad = NODES[i].matrix ? 5 : 9;
      if (px >= nx[i] - pad && px <= nx[i] + nw[i] + pad &&
          py >= ny[i] - 4 && py <= ny[i] + nh[i] + 4) return i;
    }
    return -1;
  }

  /* Which ribbon is under a point. A ribbon's x runs as
     x0 + (x1 - x0)(1.5u - 1.5u^2 + u^3), which is monotone in u, so the u
     under the pointer comes from a short bisection and the ribbon's edge at
     that u from the same cubic the drawing uses. Where two cross, the
     thinner one wins: it is the one that is hard to point at. */
  function hitLink(px, py) {
    var best = -1, bestTh = 1e9;
    for (var r = 0; r < NL; r++) {
      if (px < lx0[r] || px > lx1[r]) continue;
      var s = (px - lx0[r]) / (lx1[r] - lx0[r]);
      var lo = 0, hi = 1, u = 0.5;
      for (var k = 0; k < 14; k++) {
        u = (lo + hi) / 2;
        if (1.5 * u - 1.5 * u * u + u * u * u < s) lo = u; else hi = u;
      }
      var y = ly0[r] + (ly1[r] - ly0[r]) * (3 * u * u - 2 * u * u * u);
      var th = lth[r] < 1.2 ? 1.2 : lth[r];
      if (py >= y - 3 && py <= y + th + 3 && th < bestTh) { best = r; bestTh = th; }
    }
    return best;
  }

  /* Lineage: everything that feeds the thing in hand and everything it
     feeds. For a ribbon that is what lies upstream of its source and
     downstream of its target, through that ribbon alone. */
  function lineage(f) {
    var stack = [], n, j, r;
    hiN.fill(0); hiL.fill(0);
    if (!f) return;
    var up, down;
    if (f > 0) { up = down = f - 1; }
    else { r = -f - 1; hiL[r] = 1; up = LINKS[r][0]; down = LINKS[r][1]; }

    stack.push(up); hiN[up] = 1;
    while (stack.length) {
      n = stack.pop();
      for (j = 0; j < inLinks[n].length; j++) {
        r = inLinks[n][j]; hiL[r] = 1;
        if (!hiN[LINKS[r][0]]) { hiN[LINKS[r][0]] = 1; stack.push(LINKS[r][0]); }
      }
    }
    // Columns only ever feed the next one, so nothing downstream has been
    // marked yet and the same flags serve both walks.
    stack.push(down); hiN[down] = 1;
    while (stack.length) {
      n = stack.pop();
      for (j = 0; j < outLinks[n].length; j++) {
        r = outLinks[n][j]; hiL[r] = 1;
        if (!hiN[LINKS[r][1]]) { hiN[LINKS[r][1]] = 1; stack.push(LINKS[r][1]); }
      }
    }
  }

  function point(env) {
    var P = env.pointer, f = 0;
    if (P.hot) {
      var n = hitNode(P.rx, P.ry);
      if (n >= 0) f = n + 1;
      else {
        var r = hitLink(P.rx, P.ry);
        if (r >= 0) f = -(r + 1);
      }
    }
    focus = f;
    if (f && f !== held) { held = f; lineage(f); }
    focK += ((f ? 1 : 0) - focK) * (1 - Math.exp(-env.dt * (f ? 12 : 6)));
    if (!f && focK < 0.01) { focK = 0; held = 0; }
  }

  /* ---------- Draw -------------------------------------------------------- */

  function ribbon(ctx, r, th) {
    var cx = (lx0[r] + lx1[r]) / 2;
    ctx.moveTo(lx0[r], ly0[r]);
    ctx.bezierCurveTo(cx, ly0[r], cx, ly1[r], lx1[r], ly1[r]);
    ctx.lineTo(lx1[r], ly1[r] + th);
    ctx.bezierCurveTo(cx, ly1[r] + th, cx, ly0[r] + th, lx0[r], ly0[r] + th);
    ctx.closePath();
  }

  // How much something is lifted or set back while a lineage is lit.
  function lift(on) { return on ? 1 + 0.85 * focK : 1 - 0.62 * focK; }

  function matrix(env, i, m, t) {
    var ctx = env.ctx;
    var boost = env.light ? 1.4 : 1;
    var M = mat[m];
    var rows = clamp(Math.floor(nh[i] / CELL), 2, MAXR);
    var n = rows * 4;
    var top = ny[i] + (nh[i] - rows * CELL) / 2 + 0.75;
    var side = CELL - 1.5;
    var w = Math.min(lift(hiN[i]), 1.25);

    for (var k = 0; k < n; k++) {
      var x = nx[i] + (k & 3) * CELL, y = top + (k >> 2) * CELL;
      var age = t - (M.scanAt + (k / n) * SC);
      if (age < 0) {
        // Not reached yet this scan: idle.
        ctx.fillStyle = env.rgba("accent", 0.16 * boost * w);
        ctx.fillRect(x, y, side, side);
      } else if (M.fail[k]) {
        // Flagged: hollow and in the loss colour, and it stays that way until
        // the next scan. Hollow as well as coloured, so a flag is still a
        // flag to an eye that does not get the colour.
        var fa = (0.5 + 0.5 * Math.exp(-age * 0.5)) * w;
        ctx.fillStyle = env.rgba("bear", 0.22 * fa * boost);
        ctx.fillRect(x, y, side, side);
        ctx.strokeStyle = env.rgba("bear", 0.95 * fa * boost);
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 0.5, y + 0.5, side - 1, side - 1);
      } else {
        // Passed: a pulse that settles to checked.
        ctx.fillStyle = env.rgba("accent-hi", (0.24 + 0.62 * Math.exp(-age * 1.1)) * boost * w);
        ctx.fillRect(x, y, side, side);
      }
    }

    // The scan line itself, for as long as the checks are running.
    var prog = (t - M.scanAt) / SC;
    if (prog > 0 && prog < 1) {
      var sy = top + Math.floor(prog * rows) * CELL + side / 2;
      env.glow("accent-hi", nx[i] + MW / 2, sy, 15, 0.55);
      ctx.fillStyle = env.rgba(env.light ? "accent-hi" : "ink", 0.9);
      ctx.fillRect(nx[i] - 2, sy - 0.75, MW + 4, 1.5);
    }
  }

  function draw(env, R, t) {
    var ctx = env.ctx;
    var P = env.pointer;
    // Deep navy on white needs more alpha than pale blue on near-black.
    var boost = env.light ? 1.4 : 1;
    var i, r, k, j, tone, w, exc, th;

    /* The intro: the diagram fills from its sources, left to right, the way
       the records do. */
    var open = V.smooth(env.intro / 0.85);

    ctx.save();
    if (open < 1) {
      ctx.beginPath();
      ctx.rect(R.x - 6, R.y - 30, (R.w + 12) * open, R.h + 60);
      ctx.clip();
    }

    /* --- the ribbons: volumes, a fill that is deepest at its two ends ------ */
    for (r = 0; r < NL; r++) {
      exc = isExc(r);
      tone = exc ? "bear" : "accent";
      th = lth[r] < 1.2 ? 1.2 : lth[r];
      w = lift(hiL[r]);
      var grad = ctx.createLinearGradient(lx0[r], 0, lx1[r], 0);
      grad.addColorStop(0, env.rgba(tone, (exc ? 0.26 : 0.19) * boost * w));
      grad.addColorStop(0.5, env.rgba(tone, (exc ? 0.13 : 0.075) * boost * w));
      grad.addColorStop(1, env.rgba(tone, (exc ? 0.24 : 0.16) * boost * w));
      ctx.beginPath();
      ribbon(ctx, r, th);
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.strokeStyle = env.rgba(hiL[r] && focK > 0.02 ? (exc ? "bear" : "accent-hi") : tone,
                                 (0.24 + (hiL[r] ? 0.4 * focK : 0)) * boost * Math.min(w, 1));
      ctx.lineWidth = 0.7;
      ctx.stroke();
    }

    /* --- the current: every ribbon is carrying something all the time ------ */
    /* Lanes of short dashes sliding along the ribbon's own curve. They are
       the standing flow; the packets further down are a batch riding on it. */
    env.add();
    ctx.lineWidth = 1;
    for (r = 0; r < NL; r++) {
      exc = isExc(r);
      var lanes = lth[r] < 5 ? 1 : clamp(Math.round(lth[r] / 11), 1, LANES);
      var cxm = (lx0[r] + lx1[r]) / 2;
      ctx.strokeStyle = env.rgba(exc ? "bear" : "accent-hi", (exc ? 0.42 : 0.25) * boost * lift(hiL[r]));
      for (j = 0; j < lanes; j++) {
        var f = (j + 0.5) / lanes;
        var ya = ly0[r] + f * lth[r], yb = ly1[r] + f * lth[r];
        ctx.setLineDash([3, 11 + (j & 1) * 6]);
        ctx.lineDashOffset = -(t * FLOW * (0.82 + 0.12 * j) + fph[r * LANES + j]);
        ctx.beginPath();
        ctx.moveTo(lx0[r], ya);
        ctx.bezierCurveTo(cxm, ya, cxm, yb, lx1[r], yb);
        ctx.stroke();
      }
    }
    ctx.setLineDash([]);
    ctx.lineDashOffset = 0;

    /* --- the nodes: bars, and the validation matrices --------------------- */
    for (i = 0; i < NN; i++) {
      if (NODES[i].matrix) { matrix(env, i, i - 4, t); continue; }
      tone = i === EXC || i === REVIEW ? "bear" : "accent-hi";
      w = Math.min(lift(hiN[i]), 1.3);
      if (flash[i] > 0.03) {
        ctx.fillStyle = env.rgba(tone, 0.17 * flash[i]);
        ctx.fillRect(nx[i] - 4, ny[i] - 2, BAR + 8, nh[i] + 4);
      }
      ctx.fillStyle = env.rgba(tone, (0.56 + flash[i] * 0.44) * boost * w);
      ctx.fillRect(nx[i], ny[i], BAR, nh[i]);
    }

    /* --- the batches in flight, as packets --------------------------------- */
    /* Each one a point of light with a short tail along the ribbon. What is
       headed for the exceptions queue is already the colour of one. */
    for (var pass = 0; pass < 2; pass++) {
      tone = pass ? "bear" : (env.light ? "accent-hi" : "ink");
      ctx.strokeStyle = env.rgba(pass ? "bear" : "accent-hi", 0.5 * boost);
      ctx.fillStyle = env.rgba(tone, 0.95);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      dots.length = 0;
      for (k = 0; k < batches.length; k++) {
        var a = t - batches[k].t0, col, us;
        if (a < S0)                 { col = 0; us = a / S0; }
        else if (a < S0 + SC)       { continue; }                       // in the matrix
        else if (a < S0 + SC + S1)  { col = 1; us = (a - S0 - SC) / S1; }
        else if (a < TOTAL)         { col = 2; us = (a - S0 - SC - S1) / S2; }
        else continue;

        for (r = 0; r < NL; r++) {
          if (NODES[LINKS[r][0]].c !== col || (isExc(r) ? 1 : 0) !== pass) continue;
          var n = Math.round(vol[r] * PD);
          if (n < 1) n = 1; else if (n > MAXP) n = MAXP;
          for (i = 0; i < n; i++) {
            var u = (us - pph[r * MAXP + i]) / (1 - SPREAD);
            if (u <= 0 || u >= 1) continue;
            along(r, u, plat[r * MAXP + i], pt);
            along(r, u > 0.05 ? u - 0.05 : 0, plat[r * MAXP + i], pt2);
            ctx.moveTo(pt2[0], pt2[1]);
            ctx.lineTo(pt[0], pt[1]);
            dots.push(pt[0], pt[1]);
          }
        }
      }
      ctx.stroke();
      ctx.beginPath();
      for (i = 0; i < dots.length; i += 2) {
        env.glow(pass ? "bear" : "accent-hi", dots[i], dots[i + 1], 6, 0.5);
        ctx.moveTo(dots[i] + 1.5, dots[i + 1]);
        ctx.arc(dots[i], dots[i + 1], 1.5, 0, 6.2832);
      }
      ctx.fill();
    }
    env.norm();

    /* --- the stages, named over their columns ------------------------------ */
    if (env.mode !== "band" && R.w > 300) {
      V.setFont(ctx, 8, 500);
      V.setTrack(ctx, 1.1);
      ctx.textBaseline = "alphabetic";
      ctx.fillStyle = env.rgba("muted", 0.62 * boost);
      for (k = 0; k < NC; k++) {
        var sx = R.x + (R.w - BAR) * k / (NC - 1);
        ctx.textAlign = k === 0 ? "left" : k === NC - 1 ? "right" : "center";
        ctx.fillText(STAGE[k], k === NC - 1 ? sx + BAR : k === 0 ? sx : sx + BAR / 2, R.y - 11);
      }
      V.setTrack(ctx, 0);
    }
    ctx.restore();

    /* Keep the pipeline off the copy. Measured against the real text box, so
       it genuinely is not there rather than being washed out behind it. */
    V.softErase(ctx, env.keepOut, 12, 54);

    caption(env, R);

    /* --- the names, while the visitor is reading --------------------------- */
    /* Each beside its own bar: after it for everything that feeds onward,
       before it for the outputs, which have nothing to their right. On a
       narrow band two names can want the same ground — the exceptions queue
       and the review it drains to face each other across one short ribbon —
       so they are placed in order of claim, lit lineage first. A name that
       would land on one already down moves off the middle of its own bar if
       the bar is tall enough to let it, and is left out if not. */
    if (P.k > 0.02 && R.w > 250) {
      ctx.save();
      V.setFont(ctx, 8, 500);
      V.setTrack(ctx, 0.9);
      ctx.textBaseline = "alphabetic";
      var taken = [];
      for (var round = 0; round < 2; round++) {
        for (k = 0; k < NN; k++) {
          i = LABEL_ORDER[k];
          var lit = focK > 0.02 && hiN[i];
          if ((lit ? 0 : 1) !== round) continue;
          var out = NODES[i].c === NC - 1;
          var tw = ctx.measureText(NODES[i].name).width;
          var tx = out ? nx[i] - 7 : nx[i] + nw[i] + 7;
          var ty0 = ny[i] + nh[i] / 2 + 3, ty = ty0;
          var bx0 = out ? tx - tw : tx, bx1 = bx0 + tw, clash = true;
          var room = Math.min(13, nh[i] / 2 - 8);
          for (var go = 0; clash && go < (room >= 10 ? 3 : 1); go++) {
            ty = ty0 + (go === 1 ? -room : go === 2 ? room : 0);
            clash = false;
            for (j = 0; j < taken.length; j += 3) {
              if (bx0 < taken[j + 1] + 6 && bx1 > taken[j] - 6 &&
                  ty > taken[j + 2] - 10 && ty < taken[j + 2] + 10) { clash = true; break; }
            }
          }
          if (clash) continue;
          taken.push(bx0, bx1, ty);

          var la = P.k * (lit ? 0.96 : 0.74 * (1 - 0.5 * focK));
          // The node in hand is named on the plate beside the pointer, which
          // would otherwise be sitting on top of its own label.
          if (held === i + 1) la *= 1 - focK;
          var bad = i === EXC || i === REVIEW;
          ctx.fillStyle = env.rgba(bad ? "bear" : lit ? (env.light ? "accent-hi" : "ink") : "ink-2", la);
          ctx.textAlign = out ? "right" : "left";
          ctx.fillText(NODES[i].name, tx, ty);
        }
      }
      V.setTrack(ctx, 0);
      ctx.restore();
    }

    /* --- what is in hand ---------------------------------------------------- */
    if (focK > 0.02 && held) {
      var flow = 0, lines, tint = "accent";
      for (i = 0; i < NN; i++) if (NODES[i].c === 0) flow += nout[i];
      if (held > 0) {
        i = held - 1;
        var share = Math.round(val[i] / flow * 100) + "% OF THE FLOW";
        if (NODES[i].matrix) {
          lines = ["VALIDATE", share + "  ·  " + Math.round(failRate(i - 4, t) * 100) + "% FLAGGED"];
          // A finger that is reading this plate got it by doing exactly that.
          if (!P.touch) lines.push(V.verb + " TO SEND IT BAD DATA");
        } else {
          lines = [NODES[i].name, share];
          if (i === EXC || i === REVIEW) tint = "bear";
        }
      } else {
        r = -held - 1;
        lines = [NODES[LINKS[r][0]].name + " → " + NODES[LINKS[r][1]].name,
                 Math.round(vol[r] / flow * 100) + "% OF THE FLOW"];
        if (isExc(r)) tint = "bear";
      }
      V.tip(env, P.x, P.y, lines, focK, tint);
    }
  }

  /* The diagram fills its box edge to edge, so the caption goes under it:
     three lines beneath the sources on a wide screen, and one line split
     across the strip the band leaves at the bottom on a narrow one. */
  function caption(env, R) {
    var hint = V.hint(env, "TRACE A FLOW", "SEND A BATCH");
    if (env.mode === "band") {
      V.hud(env, R.x, R.y + R.h + 15, "DATA PIPELINE", null, null, "left");
      V.hud(env, R.x + R.w, R.y + R.h + 15, null, null, hint, "right");
      return;
    }
    var flagged = (nin[EXC] / Math.max(nin[4] + nin[5], 1e-9)) * 100;
    V.hud(env, R.x, R.y + R.h + 24,
      "DATA PIPELINE",
      "SIMULATED  ·  " + flagged.toFixed(flagged < 9.95 ? 1 : 0) + "% TO EXCEPTIONS",
      hint,
      "left");
  }

  /* ---------- Spec -------------------------------------------------------- */

  V.mount("pipeline", {
    seed: function (env) {
      var r, i;
      for (r = 0; r < NL; r++) {
        lw[r] = rnd(0.05, 0.11);
        lp[r] = rnd(0, 6.283);
        // Where each packet rides in its stream: how far behind the front,
        // and how far across the ribbon.
        for (i = 0; i < MAXP; i++) {
          pph[r * MAXP + i] = rnd(0, SPREAD);
          plat[r * MAXP + i] = rnd(0.12, 0.88);
        }
        for (i = 0; i < LANES; i++) fph[r * LANES + i] = rnd(0, 40);
      }
      flash.fill(0);
      spike[0] = spike[1] = 0;
      batches.length = 0;
      focus = held = 0; focK = 0;
      hiN.fill(0); hiL.fill(0);
      nextBatch = env.t + 0.6;
      // A scan a moment ago, so the matrices read as checked from the first
      // frame — and as the settled frame under reduced motion.
      scan(env.t - 1.0);
    },

    frame: function (env) {
      var R = plotRect(env);
      env.hot = R ? { x: R.x - 12, y: R.y - 8, w: R.w + 24, h: R.h + 16 } : null;
      if (!R) return;            // no room to draw is no reason to run the batches
      var t = env.t;

      if (!env.reduced) {
        // The first batch waits for the visitor, so they see it enter.
        if (env.intro <= 0) nextBatch = t + 0.5;
        else advance(t, env.dt);
      }
      layout(R, t);
      point(env);
      draw(env, R, t);
    },

    /* A click sends a batch. On a validation matrix it sends a bad one: the
       checks run again at once against a fail rate that has just jumped. */
    press: function (env, x, y) {
      var t = env.t;
      var n = hitNode(x, y);
      if (n >= 0 && NODES[n].matrix) {
        spike[n - 4] = 1;
        scanOne(n - 4, t);
        flash[EXC] = 1;
        return;
      }
      send(t);
    }
  });
})();
