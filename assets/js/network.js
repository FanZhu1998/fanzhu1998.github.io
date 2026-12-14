/* =============================================================================
   Hero background: a live correlation network over the 49 Fama–French industry
   portfolios — the object the honors thesis builds from real correlation
   matrices, driven here by a small simulated factor model.

   Correlations come from three factors: a market factor whose weight is lambda,
   a sector factor that carries whatever variance the market factor leaves, and
   a slowly rotating "style" factor that keeps the structure evolving. Lambda is
   driven by a regime process that flips between calm and stress, and stress
   regimes are shorter and more violent than calm ones.

   Correlations become distances the way the thesis does it, d = sqrt(2(1-rho)),
   and the layout is a stress embedding of those distances — in three
   dimensions, turning slowly, because forty-nine points fit their distances
   far better in a volume than on a plane and a volume is what the eye wants
   from a constellation. So the geometry is the correlation structure: when
   correlations rise the entire network physically contracts toward one hub,
   and when they fall it sprawls back out into sector clusters. Onnela et al.
   measured exactly that on real data — the spanning tree shrinks in a crash.

   Each frame draws the faint web of the strongest pairwise correlations, the
   minimum spanning tree over d as the bright backbone, a flash on every edge
   the tree rewires, node size by MST degree, and — on a regime shift — a
   wave that runs out along the tree from the node that took the shock, which
   is how a shock actually travels through a market: along its strongest links.

   The visitor can lean the constellation with the pointer, point at an
   industry to read what it is and what it moves with, and click to shift the
   regime by hand.
   ========================================================================== */

(function () {
  "use strict";

  var V = window.FZViz;
  if (!V) return;

  // Fama–French 49 industry portfolios, in the library's own order.
  var INDUSTRIES = [
    "Agric", "Food", "Soda", "Beer", "Smoke", "Toys", "Fun", "Books", "Hshld",
    "Clths", "Hlth", "MedEq", "Drugs", "Chems", "Rubbr", "Txtls", "BldMt",
    "Cnstr", "Steel", "FabPr", "Mach", "ElcEq", "Autos", "Aero", "Ships",
    "Guns", "Gold", "Mines", "Coal", "Oil", "Util", "Telcm", "PerSv", "BusSv",
    "Hardw", "Softw", "Chips", "LabEq", "Paper", "Boxes", "Trans", "Whlsl",
    "Rtail", "Meals", "Banks", "Insur", "RlEst", "Fin", "Other"
  ];

  // What each of those abbreviates, for the label a pointed-at node gets.
  var FULL = [
    "Agriculture", "Food Products", "Candy & Soda", "Beer & Liquor", "Tobacco",
    "Recreation", "Entertainment", "Printing & Publishing", "Consumer Goods",
    "Apparel", "Healthcare", "Medical Equipment", "Pharmaceuticals", "Chemicals",
    "Rubber & Plastics", "Textiles", "Construction Materials", "Construction",
    "Steel Works", "Fabricated Products", "Machinery", "Electrical Equipment",
    "Automobiles & Trucks", "Aircraft", "Shipbuilding & Rail", "Defense",
    "Precious Metals", "Mining", "Coal", "Petroleum & Gas", "Utilities",
    "Communication", "Personal Services", "Business Services", "Computers",
    "Software", "Electronic Equipment", "Measuring & Control", "Business Supplies",
    "Shipping Containers", "Transportation", "Wholesale", "Retail",
    "Restaurants & Hotels", "Banking", "Insurance", "Real Estate", "Trading",
    "Other"
  ];

  /* Sector of each industry above: 0 consumer/staples, 1 healthcare,
     2 industrials, 3 energy & materials, 4 technology, 5 financials,
     6 services/retail/transport, 7 utilities & telecom. The sector factor is
     what produces visible blocks in a calm regime — and what a stress regime
     drowns out. */
  var SECTOR = [
    0, 0, 0, 0, 0, 0, 6, 6, 0, 0,
    1, 1, 1,
    3, 2, 2, 2, 2, 3, 2, 2, 2, 2, 2, 2, 2,
    3, 3, 3, 3,
    7, 7,
    6, 6,
    4, 4, 4, 4,
    2, 2,
    6, 6, 6, 6,
    5, 5, 5, 5,
    6
  ];

  var SECTOR_NAME = [
    "Consumer", "Healthcare", "Industrials", "Energy & Materials",
    "Technology", "Financials", "Services", "Utilities & Telecom"
  ];

  /* ---------- Tunables ---------------------------------------------------- */

  var STEP = 1 / 60;     // one simulation step, in seconds; every rate below is per step
  var RATE = 0.22;       // fraction of each solver move taken per step
  var SCALE = 0.34;      // distance scale, as a share of the short canvas side
  var MAXWEB = 320;      // hard cap on faint correlation edges drawn
  var STYLE_AMP = 0.30;  // how much the rotating style factor can move a pair
  var SPIN = 0.05;       // radians a second the constellation turns on its own
  var PITCH = 0.30;      // how far above the equator it is seen from, at rest
  var LEAN_YAW = 0.46;   // how far the pointer can lean it, side to side
  var LEAN_PITCH = 0.30; // …and up and down
  var FOCAL = 2.8;       // camera distance, in units of the distance scale
  var PICK = 30;         // px within which a node counts as pointed at
  var WAVE_GAP = 0.12;   // seconds a shock takes to cross one tree edge…
  var WAVE_T = 0.34;     // …and the pulse that shows it doing so

  /* ---------- State ------------------------------------------------------- */

  var nodes = [];
  var n = 0;
  var rho = null;        // Float32Array(n*n) correlation
  var dst = null;        // Float32Array(n*n) sqrt(2(1-rho))
  var flash = null;      // Float32Array(n*n) rewire flash, decays
  var mstNow = null;     // Uint8Array(n*n)
  var mstPrev = null;    // Uint8Array(n*n)
  var edges = [];        // [i, j] pairs currently in the tree
  var inTree = null, best = null, from = null;   // Prim scratch, reused
  var nx = null, ny = null, nz = null;           // solver scratch, reused
  var eps = null;        // Float32Array(n*n) fixed per-pair idiosyncrasy

  // Where each node lands on screen this frame.
  var sxp = null, syp = null, near = null, per = null;
  var order = [];        // node indices, far to near

  // The tree as adjacency lists, rebuilt with it.
  var adjAt = null, adjTo = null;
  var bfsDepth = null, bfsFrom = null, queue = null;
  var born = null;       // each node's depth from the hub at seed, for the intro

  var webX = new Float32Array(MAXWEB * 4);
  var webB = new Uint8Array(MAXWEB);
  var webN = 0;
  var HIST = 40;
  var hist = new Int32Array(HIST);

  /* A fixed affinity between each pair of sectors, drawn once. Some sectors
     travel together, some pull apart — it is what gives the calm regime a
     shape instead of eight interchangeable blobs. A stressed market scales
     it out of the way. */
  var SECTORS = 8;
  var secAff = new Float32Array(SECTORS * SECTORS);
  (function () {
    for (var g = 0; g < SECTORS; g++) {
      for (var h = g + 1; h < SECTORS; h++) {
        var v = -0.24 + Math.random() * 0.52;
        secAff[g * SECTORS + h] = secAff[h * SECTORS + g] = v;
      }
    }
  })();

  var S = 1, sx = 1;           // distance scale; horizontal stretch
  var cx0 = 0, cy0 = 0;        // where the network is centred
  var hudX = 0, hudY = 0;      // where its caption sits
  var quiet = false;           // no room for one: the network is only a backdrop
  var clock = 0, frame = 0, acc = 0;
  var spin = 0, leanY = 0, leanP = 0;
  var meanRho = 0, hub = 0, born0 = 1;
  var hudLine = "", hudAt = -1;

  // Regime process.
  var lambda = 0.07, lamFrom = 0.07, lamTo = 0.07;
  var shiftT = 1, shiftDur = 200, nextShift = 600;
  var stressed = false, pulse = 0;

  var rings = [];        // regime shockwaves in flight
  var waves = [];        // pulses running out along the tree
  var hov = -1, hovK = 0;

  function nodeCount(W) {
    if (W < 620) return 24;
    if (W < 1000) return 34;
    return INDUSTRIES.length;
  }

  function seed(env) {
    place(env);

    n = nodeCount(env.W);
    nodes = new Array(n);

    // Spread the sample across the whole industry list so the sector mix holds
    // at every screen size.
    for (var i = 0; i < n; i++) {
      var src = Math.floor(i * INDUSTRIES.length / n);
      // A point somewhere in a ball: three normals have no preferred direction.
      var gx = gauss(), gy = gauss(), gz = gauss();
      nodes[i] = {
        name: INDUSTRIES[src],
        full: FULL[src],
        sector: SECTOR[src],
        beta: 0.82 + Math.random() * 0.34,   // market beta
        sload: 0.80 + Math.random() * 0.18,  // sector loading
        ph1: Math.random() * 6.283,
        ph2: Math.random() * 6.283,
        w1: 0.13 + Math.random() * 0.20,     // style rotation speed
        w2: 0.13 + Math.random() * 0.20,
        amp: STYLE_AMP * (0.55 + Math.random() * 0.45),
        a: 0, b: 0, u: 0, v: 0,
        x: gx * S * 0.6, y: gy * S * 0.6, z: gz * S * 0.6,
        deg: 0,
        flare: 0
      };
    }

    rho = new Float32Array(n * n);
    dst = new Float32Array(n * n);
    flash = new Float32Array(n * n);
    mstNow = new Uint8Array(n * n);
    mstPrev = new Uint8Array(n * n);
    inTree = new Uint8Array(n);
    best = new Float64Array(n);
    from = new Int32Array(n);
    nx = new Float64Array(n);
    ny = new Float64Array(n);
    nz = new Float64Array(n);
    sxp = new Float32Array(n);
    syp = new Float32Array(n);
    near = new Float32Array(n);
    per = new Float32Array(n);
    adjAt = new Int16Array(n + 1);
    adjTo = new Int16Array(2 * n);
    bfsDepth = new Int16Array(n);
    bfsFrom = new Int16Array(n);
    queue = new Int16Array(n);
    born = new Float32Array(n);
    order = new Array(n);
    for (i = 0; i < n; i++) order[i] = i;

    // A fixed idiosyncratic term per pair, so a sector is a cluster with real
    // internal structure rather than a blob of interchangeable points.
    eps = new Float32Array(n * n);
    for (i = 0; i < n; i++) {
      for (var j = i + 1; j < n; j++) {
        var e = (Math.random() - 0.5) * 0.20;
        eps[i * n + j] = eps[j * n + i] = e;
      }
    }

    // Pre-settle so the first painted frame is already a network rather than
    // a cloud of points converging, then prime the tree so the first frame
    // does not read every edge as a fresh rewiring and flash all of them.
    for (var k = 0; k < 170; k++) { correlate(); layout(1); }
    mst();
    flash.fill(0);

    // The intro lights the tree outward from its hub, so remember how far
    // along it each node sits right now.
    findHub();
    walk(hub);
    born0 = 1;
    for (i = 0; i < n; i++) {
      born[i] = bfsDepth[i];
      if (born[i] > born0) born0 = born[i];
    }

    rings.length = 0;
    waves.length = 0;
    hov = -1; hovK = 0;
    acc = 0;
    hudAt = -1;
  }

  function gauss() {
    var u = 1 - Math.random(), v = Math.random();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(6.283185307 * v);
  }

  /* Where the network sits and how big it is.

     Wide screens: right of centre, since the hero scrim darkens the left third
     behind the text, with a little horizontal stretch so a wide hero fills.

     Narrow screens: the copy spans the full width, so the network takes the
     clear band between the nav and the copy instead. Measured, not guessed —
     how much room that is depends on the height of the phone — and the scale
     is set so the cloud fits it, since the layout keeps the cloud within about
     1.2 S of its centre. */
  function place(env) {
    var W = env.W, H = env.H;
    var host = env.host;
    var inner = host && host.querySelector(".hero__inner");
    var eyebrow = host && host.querySelector(".hero__eyebrow");
    var eb = eyebrow ? V.rectWithin(eyebrow, host) : null;

    if (env.mode === "band") {
      var nav = document.querySelector(".nav");
      var top = nav ? nav.offsetHeight : 0;
      var bottom = inner ? inner.offsetTop : H * 0.4;
      /* The caption is one line under the nav — the copy's soft edge would
         swallow it at the bottom — and the cloud starts below that line. On
         a short phone, or any phone on its side, the band is too shallow to
         hold a line of type and the smallest cloud both. The type gives way:
         no caption, and with no caption to say the figures are simulated, no
         plate of figures either. The network is then the backdrop it always
         was, and a tap still shocks it. */
      quiet = bottom - top < 94;
      var cap = quiet ? 0 : 16;
      S = Math.max(24, ((bottom - top - cap) / 2 - 10) / 1.2);
      sx = Math.max(1, Math.min(W * 0.42 / (1.2 * S), 1.6));
      cx0 = W / 2;
      cy0 = (top + cap + bottom) / 2;
      env.hot = { x: 0, y: top, w: W, h: Math.max(0, bottom - top) };
      env.cold = null;
      hudX = eb ? eb.x : 20;
      hudY = top + 19;
    } else {
      quiet = false;
      S = Math.min(W / 1.25, H) * SCALE;
      sx = Math.max(1, Math.min(W / H, 1.3));
      cx0 = W * (W >= 1000 ? 0.655 : 0.5);
      cy0 = H * 0.5;
      env.hot = { x: 0, y: 0, w: W, h: H };
      /* The copy, block by block, each narrowed to the width its text really
         sets to. The network is knocked back under these and nowhere else —
         so it passes behind the words as a ghost and comes up to full
         strength in the gaps between them — and they are not places to point
         at the network from. */
      var copy = [];
      var sel = [".hero__eyebrow", ".hero__name", ".hero__sub", ".hero__cta"];
      for (var i = 0; i < sel.length; i++) {
        var r = inkOf(host && host.querySelector(sel[i]), host);
        if (r) copy.push(r);
      }
      env.cold = copy.length ? copy : null;
      hudX = eb ? eb.x + eb.w : W - 40;
      var navH = document.querySelector(".nav");
      hudY = (navH ? navH.offsetHeight : 72) + 34;
    }
  }

  /* The ink of one block of copy: its layout box, narrowed to the width the
     text in it actually runs to. A heading is a full-width block however
     short its words are, and knocking the network back across all of that
     would empty half the hero for nothing. */
  function inkOf(el, host) {
    if (!el) return null;
    var r = V.rectWithin(el, host);
    if (!r) return null;
    if (document.createRange) {
      var rg = document.createRange();
      rg.selectNodeContents(el);
      var b = rg.getBoundingClientRect();
      if (b && b.width > 0 && b.width < r.w) r.w = b.width;
    }
    return r;
  }

  /* ---------- Regime ------------------------------------------------------ */

  /* Flip the regime. Stress arrives faster than it leaves and does not last
     as long, as in the data; a flip the visitor asked for arrives faster
     still, because a click should be answered. The node that takes the shock
     sends it out along the tree. */
  function shift(epicentre, x, y, asked) {
    stressed = !stressed;
    lamFrom = lambda;
    lamTo = stressed ? 0.60 + Math.random() * 0.24 : 0.03 + Math.random() * 0.09;
    shiftT = 0;
    shiftDur = stressed ? (asked ? 64 : 90 + Math.random() * 60)
                        : (asked ? 150 : 190 + Math.random() * 120);
    nextShift = frame + Math.round(stressed ? 420 + Math.random() * 420
                                            : 780 + Math.random() * 600);
    pulse = 1;
    rings.push({ x: x, y: y, u: 0, stress: stressed });
    if (rings.length > 4) rings.shift();
    send(epicentre, stressed);
  }

  function regime() {
    frame++;

    if (frame >= nextShift) shift(hub, sxp[hub], syp[hub], false);

    if (shiftT < 1) {
      shiftT = Math.min(1, shiftT + 1 / shiftDur);
      var e = shiftT * shiftT * (3 - 2 * shiftT);   // smoothstep
      lambda = lamFrom + (lamTo - lamFrom) * e;
    }

    pulse *= 0.977;
    for (var k = rings.length - 1; k >= 0; k--) {
      rings[k].u += 1 / 95;
      if (rings[k].u >= 1) rings.splice(k, 1);
    }
  }

  /* ---------- Correlation model ------------------------------------------- */

  function correlate() {
    var i, j, sum = 0;

    for (i = 0; i < n; i++) {
      var p = nodes[i];
      // Market loading takes lambda of the variance; the sector factor gets
      // what is left, so a stressed market genuinely crowds sectors out.
      p.a = Math.min(0.985, p.beta * Math.sqrt(lambda));
      p.b = Math.sqrt(Math.max(0, 1 - p.a * p.a)) * p.sload;
      p.u = Math.cos(clock * p.w1 + p.ph1) * p.amp;
      p.v = Math.sin(clock * p.w2 + p.ph2) * p.amp;
    }

    for (i = 0; i < n; i++) {
      var a = nodes[i];
      rho[i * n + i] = 1;
      for (j = i + 1; j < n; j++) {
        var b = nodes[j];
        var r = a.a * b.a
              + (a.sector === b.sector
                   ? a.b * b.b
                   : secAff[a.sector * SECTORS + b.sector] * (1 - lambda))
              + eps[i * n + j] * (1 - lambda)
              + a.u * b.u + a.v * b.v;
        if (r > 0.985) r = 0.985; else if (r < -0.55) r = -0.55;
        rho[i * n + j] = rho[j * n + i] = r;
        sum += r;
        var d = Math.sqrt(2 * (1 - r));
        dst[i * n + j] = dst[j * n + i] = d;
      }
    }

    meanRho = n > 1 ? sum / (n * (n - 1) / 2) : 0;
  }

  /* Prim's algorithm over the correlation distances. O(n^2). */
  function mst() {
    var i, j;

    edges.length = 0;
    mstNow.fill(0);
    inTree.fill(0);
    for (i = 0; i < n; i++) { best[i] = Infinity; from[i] = -1; nodes[i].deg = 0; }
    if (n < 2) return;
    best[0] = 0;

    for (var k = 0; k < n; k++) {
      var u = -1, bd = Infinity;
      for (i = 0; i < n; i++) {
        if (!inTree[i] && best[i] < bd) { bd = best[i]; u = i; }
      }
      if (u === -1) break;
      inTree[u] = 1;

      var f = from[u];
      if (f !== -1) {
        edges.push(f, u);
        mstNow[f * n + u] = mstNow[u * n + f] = 1;
        nodes[u].deg++;
        nodes[f].deg++;
        // An edge the tree did not have last frame is a rewiring: flash it.
        if (!mstPrev[f * n + u]) flash[f * n + u] = flash[u * n + f] = 1;
      }

      for (j = 0; j < n; j++) {
        if (inTree[j]) continue;
        var d = dst[u * n + j];
        if (d < best[j]) { best[j] = d; from[j] = u; }
      }
    }

    var swap = mstPrev; mstPrev = mstNow; mstNow = swap;

    // The same tree as adjacency lists, for walking it.
    adjAt[0] = 0;
    for (i = 0; i < n; i++) adjAt[i + 1] = adjAt[i] + nodes[i].deg;
    for (i = 0; i < n; i++) from[i] = adjAt[i];
    for (k = 0; k < edges.length; k += 2) {
      adjTo[from[edges[k]]++] = edges[k + 1];
      adjTo[from[edges[k + 1]]++] = edges[k];
    }
  }

  function findHub() {
    hub = 0;
    for (var i = 1; i < n; i++) if (nodes[i].deg > nodes[hub].deg) hub = i;
  }

  /* Breadth-first over the tree from `src`: how many edges away every node
     is, and which node it is reached from. */
  function walk(src) {
    var head = 0, tail = 0, i;
    for (i = 0; i < n; i++) { bfsDepth[i] = -1; bfsFrom[i] = -1; }
    bfsDepth[src] = 0;
    queue[tail++] = src;
    while (head < tail) {
      var u = queue[head++];
      for (var k = adjAt[u]; k < adjAt[u + 1]; k++) {
        var v = adjTo[k];
        if (bfsDepth[v] !== -1) continue;
        bfsDepth[v] = bfsDepth[u] + 1;
        bfsFrom[v] = u;
        queue[tail++] = v;
      }
    }
  }

  /* A shock leaves `src` and crosses the tree one edge at a time. */
  function send(src, stress) {
    walk(src);
    nodes[src].flare = 1;
    for (var i = 0; i < n; i++) {
      if (bfsFrom[i] === -1) continue;
      waves.push({
        a: bfsFrom[i], b: i,
        at: clock + (bfsDepth[i] - 1) * WAVE_GAP,
        stress: stress
      });
    }
  }

  /* Threshold that keeps the faint correlation web near a target edge count.
     A stressed market lifts every correlation at once, so the web genuinely
     densifies — the cap is what stops it from becoming a solid block. */
  function webThreshold() {
    var target = Math.min(MAXWEB, Math.round(n * (2.6 + 2.4 * lambda)));
    hist.fill(0);
    var i, j, total = 0;

    for (i = 0; i < n; i++) {
      for (j = i + 1; j < n; j++) {
        var r = rho[i * n + j];
        if (r <= 0) continue;
        var b = (r * HIST) | 0;
        if (b >= HIST) b = HIST - 1;
        hist[b]++;
        total++;
      }
    }
    if (!total) return 1;

    var sum = 0;
    for (var k = HIST - 1; k >= 0; k--) {
      sum += hist[k];
      if (sum >= target) return k / HIST;
    }
    return 0;
  }

  /* ---------- Layout ------------------------------------------------------ */

  /* One SMACOF (stress majorisation) sweep, in three dimensions. Each node
     moves toward the point that best satisfies its target distance to every
     other node, weighted 1/d^2 so the strongest correlations dominate the
     fit. Taking only a fraction of that step per frame is what turns the
     solver into the animation: the layout is always chasing a correlation
     matrix that has already moved on. */
  function layout(rate) {
    var i, j;

    for (i = 0; i < n; i++) {
      var xi = nodes[i].x, yi = nodes[i].y, zi = nodes[i].z;
      var ax = 0, ay = 0, az = 0, aw = 0;

      for (j = 0; j < n; j++) {
        if (j === i) continue;
        var tgt = S * dst[i * n + j];
        if (tgt < 1) tgt = 1;
        var q = nodes[j];
        var dx = xi - q.x, dy = yi - q.y, dz = zi - q.z;
        var L = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (L < 0.01) { L = 0.01; dx = 0.01; dy = 0; dz = 0; }
        var w = 1 / (tgt * tgt);
        var s = tgt / L;
        ax += w * (q.x + dx * s);
        ay += w * (q.y + dy * s);
        az += w * (q.z + dz * s);
        aw += w;
      }

      nx[i] = ax / aw;
      ny[i] = ay / aw;
      nz[i] = az / aw;
    }

    var mx = 0, my = 0, mz = 0;
    for (i = 0; i < n; i++) {
      var p = nodes[i];
      p.x += (nx[i] - p.x) * rate;
      p.y += (ny[i] - p.y) * rate;
      p.z += (nz[i] - p.z) * rate;
      mx += p.x; my += p.y; mz += p.z;
    }

    // The stress solution is translation-invariant, so re-centre every frame.
    mx /= n; my /= n; mz /= n;
    for (i = 0; i < n; i++) { nodes[i].x -= mx; nodes[i].y -= my; nodes[i].z -= mz; }
  }

  /* ---------- Camera ------------------------------------------------------ */

  /* Turn, tilt, and a mild perspective. `near` runs 0 at the back of the
     cloud to 1 at the front and grades everything drawn — size, weight and
     alpha — which is all the depth cue a wireframe needs. */
  function project() {
    var yaw = spin + leanY;
    var pit = PITCH + leanP;
    var cyw = Math.cos(yaw), syw = Math.sin(yaw);
    var cp = Math.cos(pit), sp = Math.sin(pit);
    var F = S * FOCAL, span = S * 1.25;

    for (var i = 0; i < n; i++) {
      var p = nodes[i];
      var x1 = p.x * cyw + p.z * syw;
      var z1 = -p.x * syw + p.z * cyw;
      var y1 = p.y * cp - z1 * sp;
      var z2 = p.y * sp + z1 * cp;
      var k = F / (F + z2);
      sxp[i] = cx0 + x1 * k * sx;
      syp[i] = cy0 + y1 * k;
      per[i] = k;
      var d = 0.5 - z2 / (2 * span);
      near[i] = d < 0 ? 0 : d > 1 ? 1 : d;
    }

    order.sort(byDepth);
  }

  function byDepth(a, b) { return near[a] - near[b]; }

  function lean(env) {
    var P = env.pointer;
    var ty = 0, tp = 0;
    if (P.k > 0) {
      ty = Math.max(-1, Math.min(1, (P.x - cx0) / (env.W * 0.5))) * LEAN_YAW * P.k;
      tp = Math.max(-1, Math.min(1, (P.y - cy0) / (env.H * 0.5))) * -LEAN_PITCH * P.k;
    }
    var e = 1 - Math.exp(-env.dt * 2.6);
    leanY += (ty - leanY) * e;
    leanP += (tp - leanP) * e;
    // Holding still under a pointed-at node is easier if the node does too.
    spin += env.dt * SPIN * (1 - 0.9 * hovK);
  }

  /* Which node the pointer is on, if any. Nearer nodes win a close call. */
  function pick(env) {
    var P = env.pointer, hit = -1;
    if (P.hot && P.k > 0.05) {
      var bd = PICK * PICK;
      for (var i = 0; i < n; i++) {
        var dx = sxp[i] - P.rx, dy = syp[i] - P.ry;
        var d = (dx * dx + dy * dy) * (1.3 - 0.3 * near[i]);
        // The node already held keeps it unless another is clearly closer.
        if (i === hov) d *= 0.6;
        if (d < bd) { bd = d; hit = i; }
      }
    }
    if (hit !== -1) hov = hit;
    hovK += ((hit !== -1 ? 1 : 0) - hovK) * (1 - Math.exp(-env.dt * 11));
    if (hit === -1 && hovK < 0.02) { hov = -1; hovK = 0; }
  }

  /* ---------- Draw -------------------------------------------------------- */

  function draw(env) {
    var ctx = env.ctx;
    if (n < 2) return;

    // Deep navy on white needs more alpha than pale blue on near-black, and
    // gets none of the brightening that overlapping strokes give in the dark.
    var lt = env.light;
    var boost = (1 + pulse * 0.8) * (lt ? 1.35 : 1);
    var i, j, k;

    project();
    findHub();

    /* The intro: the tree lights outward from its hub, one edge at a time. */
    var front = V.smooth(env.intro) * (born0 + 2.5);
    var all = env.intro >= 1;
    function lit(i) { return all ? 1 : V.clamp01((front - born[i]) / 1.6); }
    var fade = all ? 1 : V.smooth(env.intro * 1.4);

    env.add();

    /* A breath of light behind the whole thing, so the constellation sits in
       a volume rather than on a flat ground — and a warm one under the hub
       when the market is stressed. */
    var hx = sxp[hub], hy = syp[hub];
    env.glow("accent", cx0, cy0, S * 2.0, (lt ? 0.05 : 0.085) * fade);
    if (lambda > 0.12) {
      env.glow("bear", hx, hy, S * (0.5 + lambda * 0.7), (lambda - 0.12) * (lt ? 0.16 : 0.24) * fade);
    }

    /* Faint correlation web, collected once and stroked in six alpha buckets
       — three strengths, front and back — so the whole layer costs six paths
       rather than 300. */
    var thr = webThreshold();
    var span = Math.max(1e-3, 0.985 - thr);
    webN = 0;
    for (i = 0; i < n && webN < MAXWEB; i++) {
      for (j = i + 1; j < n && webN < MAXWEB; j++) {
        var r = rho[i * n + j];
        if (r < thr || mstPrev[i * n + j]) continue;
        var s = (r - thr) / span;
        var o = webN * 4;
        webX[o] = sxp[i]; webX[o + 1] = syp[i];
        webX[o + 2] = sxp[j]; webX[o + 3] = syp[j];
        webB[webN] = (s > 0.66 ? 2 : (s > 0.33 ? 1 : 0)) +
                     ((near[i] + near[j]) > 1 ? 3 : 0);
        webN++;
      }
    }

    var webAlpha = [0.032, 0.055, 0.085, 0.07, 0.115, 0.175];
    for (k = 0; k < 6; k++) {
      ctx.beginPath();
      for (i = 0; i < webN; i++) {
        if (webB[i] !== k) continue;
        var q = i * 4;
        ctx.moveTo(webX[q], webX[q + 1]);
        ctx.lineTo(webX[q + 2], webX[q + 3]);
      }
      ctx.strokeStyle = env.rgba("accent", webAlpha[k] * boost * fade * fade);
      ctx.lineWidth = k < 3 ? 0.5 : 0.6;
      ctx.stroke();
    }

    /* The spanning tree: the backbone, brighter where the correlation is
       stronger and where it is nearer, with a soft stroke under the crisp one
       so it glows, and flaring wherever the tree has just rewired. */
    for (k = 0; k < edges.length; k += 2) {
      var ia = edges[k], ib = edges[k + 1];
      var show = Math.min(lit(ia), lit(ib));
      if (show <= 0) continue;
      var cr = rho[ia * n + ib];
      var t = Math.max(0, Math.min(1, (cr - 0.25) / 0.7));
      var fl = flash[ia * n + ib];
      var nr = (near[ia] + near[ib]) * 0.5;
      var pk = (per[ia] + per[ib]) * 0.5;
      var dep = 0.2 + 0.8 * nr * nr;
      var alpha = Math.min(0.9, (0.16 + t * 0.40) * dep * boost + fl * 0.5) * show;
      var wid = (0.5 + t * 0.75) * pk + fl * 1.1;
      var tone = fl > 0.04 ? (stressed ? "bear" : "accent-hi") : "accent";

      ctx.beginPath();
      ctx.moveTo(sxp[ia], syp[ia]);
      ctx.lineTo(sxp[ib], syp[ib]);
      ctx.strokeStyle = env.rgba(tone, alpha * (lt ? 0.12 : 0.17));
      ctx.lineWidth = wid * 3.4 + 1;
      ctx.stroke();
      ctx.strokeStyle = env.rgba(tone, alpha);
      ctx.lineWidth = wid;
      ctx.stroke();
    }

    /* A shock crossing the tree: a bead and a short tail on every edge, each
       leaving as the one before it arrives. */
    for (k = 0; k < waves.length; k++) {
      var wv = waves[k];
      var u = (clock - wv.at) / WAVE_T;
      if (u <= 0 || u >= 1) continue;
      var e = u * u * (3 - 2 * u);
      var u0 = Math.max(0, e - 0.34);
      var ax = sxp[wv.a], ay = syp[wv.a];
      var bx = sxp[wv.b], by = syp[wv.b];
      var wt = wv.stress ? "bear" : "accent-hi";
      ctx.beginPath();
      ctx.moveTo(ax + (bx - ax) * u0, ay + (by - ay) * u0);
      ctx.lineTo(ax + (bx - ax) * e, ay + (by - ay) * e);
      ctx.strokeStyle = env.rgba(wt, 0.85);
      ctx.lineWidth = 1.8;
      ctx.stroke();
      env.glow(wt, ax + (bx - ax) * e, ay + (by - ay) * e, 11, 0.75);
    }

    /* Nodes, sized by MST degree — the centrality measure the thesis uses —
       back to front, each a soft halo under a crisp core. */
    for (k = 0; k < n; k++) {
      i = order[k];
      var p = nodes[i];
      var sh = lit(i);
      if (sh <= 0) continue;
      var d = Math.min(p.deg, 7);
      var rad = nodeRadius(i);
      var dp = 0.26 + 0.74 * near[i];
      var hot = p.flare;
      env.glow(hot > 0.05 && stressed ? "bear" : "accent", sxp[i], syp[i],
               rad * 5.2 + 3 + hot * 16,
               Math.min(0.9, (0.16 + d * 0.04) * dp * boost + hot * 0.5) * sh * (lt ? 0.7 : 1));
      ctx.fillStyle = env.rgba("accent-hi",
        Math.min(0.98, (0.5 + d * 0.07) * dp * boost + hot * 0.4) * sh);
      ctx.beginPath();
      ctx.arc(sxp[i], syp[i], rad + hot * 1.4, 0, 6.2832);
      ctx.fill();
    }

    /* The dominant hub gets a halo that swells with lambda — in a stressed
       market one node ends up holding the tree together. */
    var halo = (7 + lambda * 16 + Math.sin(clock * 1.6) * 1.6) * per[hub];
    ctx.strokeStyle = env.rgba(lambda > 0.3 ? "bear" : "accent",
      (0.10 + lambda * 0.26) * lit(hub) * (lt ? 1.3 : 1));
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(hx, hy, halo, 0, 6.2832);
    ctx.stroke();

    /* Regime shift: a shockwave out of wherever it started. */
    var maxR = Math.hypot(env.W, env.H) * 0.55;
    for (k = 0; k < rings.length; k++) {
      var rg = rings[k];
      var ru = 1 - Math.pow(1 - rg.u, 2.2);
      ctx.strokeStyle = env.rgba(rg.stress ? "bear" : "accent-hi", (1 - rg.u) * (lt ? 0.5 : 0.36));
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(rg.x, rg.y, ru * maxR, 0, 6.2832);
      ctx.stroke();
    }

    env.norm();

    /* Label the hubs only. */
    if (env.W >= 860) {
      V.setFont(ctx, 9, 500);
      V.setTrack(ctx, 0.5);
      for (i = 0; i < n; i++) {
        var q2 = nodes[i];
        if (q2.deg < 5 || i === hov) continue;
        ctx.fillStyle = env.rgba("muted", (0.22 + 0.5 * near[i]) * lit(i) * (lt ? 1.2 : 1));
        ctx.fillText(q2.name, sxp[i] + nodeRadius(i) + 5, syp[i] + 3);
      }
      V.setTrack(ctx, 0);
    }

    /* Knock the network back under the copy: most of the way, not all of it,
       so it still reads as passing behind the words rather than stopping at
       them. Measured against the text itself, so it follows the copy however
       it reflows. */
    if (env.cold) {
      ctx.globalAlpha = 0.8;
      for (k = 0; k < env.cold.length; k++) V.softErase(ctx, env.cold[k], 12, 62);
      ctx.globalAlpha = 1;
    }

    pointed(env);
    caption(env);
  }

  function nodeRadius(i) {
    return (1.25 + Math.min(nodes[i].deg, 7) * 0.48) * per[i];
  }

  /* The pointed-at industry: ringed, its tree links picked out and the nodes
     at the far end of them named, and a plate saying what it is, which sector
     it sits in and what it is moving with most. */
  function pointed(env) {
    if (hov < 0 || hovK <= 0.02 || hov >= n) return;
    var ctx = env.ctx, p = nodes[hov], k, j;
    var x = sxp[hov], y = syp[hov];
    var rad = nodeRadius(hov);

    env.add();
    for (k = adjAt[hov]; k < adjAt[hov + 1]; k++) {
      j = adjTo[k];
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(sxp[j], syp[j]);
      ctx.strokeStyle = env.rgba("accent-hi", 0.2 * hovK);
      ctx.lineWidth = 6;
      ctx.stroke();
      ctx.strokeStyle = env.rgba("accent-hi", 0.9 * hovK);
      ctx.lineWidth = 1.5;
      ctx.stroke();
      env.glow("accent-hi", sxp[j], syp[j], 12, 0.5 * hovK);
    }
    env.glow("accent-hi", x, y, 26, 0.7 * hovK);
    env.norm();

    ctx.strokeStyle = env.rgba("accent-hi", 0.9 * hovK);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(x, y, rad + 5 + (1 - hovK) * 6, 0, 6.2832);
    ctx.stroke();

    // A cloud squeezed into a band too shallow for a caption is too small to
    // write on: the ring and the lit links are the whole answer there.
    if (quiet) return;

    V.setFont(ctx, 9, 500);
    V.setTrack(ctx, 0.5);
    ctx.fillStyle = env.rgba("ink-2", 0.85 * hovK);
    for (k = adjAt[hov]; k < adjAt[hov + 1]; k++) {
      j = adjTo[k];
      ctx.fillText(nodes[j].name, sxp[j] + 7, syp[j] + 3);
    }
    V.setTrack(ctx, 0);

    // What it moves with most, straight off the correlation matrix.
    var bj = -1, br = -2;
    for (j = 0; j < n; j++) {
      if (j === hov) continue;
      if (rho[hov * n + j] > br) { br = rho[hov * n + j]; bj = j; }
    }
    var lines = [p.full.toUpperCase(), SECTOR_NAME[p.sector].toUpperCase() +
                 "  ·  " + p.deg + (p.deg === 1 ? " LINK" : " LINKS")];
    if (bj >= 0) lines.push("ρ " + br.toFixed(2) + "  WITH  " + nodes[bj].full.toUpperCase());
    // The caption says the figures are simulated on every screen — on a band
    // too, see below — so the plate has no need to repeat it. (Where there is
    // no caption there is no plate: that case has already returned.)
    V.tip(env, x, y, lines, hovK, null, { plain: true });
  }

  function caption(env) {
    // The readout changes a few times a second, not sixty: digits that tick
    // every frame are a flicker, not a number.
    if (env.t - hudAt > 0.3 || hudAt < 0) {
      hudLine = "SIMULATED  ·  " + n + " INDUSTRIES  ·  MEAN ρ " + meanRho.toFixed(2);
      hudAt = env.t;
    }
    var state = lambda > 0.3 ? "STRESS" : "CALM";

    /* On a narrow screen, one line under the nav, which is all the cloud
       leaves free: the name on the left and, on the right, that it is
       simulated — a tap puts a correlation up beside a real industry's name,
       and the three lines that say so on a wide screen do not fit here — and
       what a tap does. The regime needs no word of its own: the hint names
       the way out of it. Where even that is too long for the line, the name
       gives up its first word. */
    if (env.mode === "band") {
      if (quiet) return;
      var title = "CORRELATION NETWORK";
      var act = "SIMULATED  ·  " + V.verb + " TO " + (stressed ? "CALM" : "SHOCK");
      var c = env.ctx;
      V.setFont(c, 9, 500);
      V.setTrack(c, 1.2);
      if (24 + c.measureText(title).width + c.measureText(act).width > env.W - 2 * hudX) title = "NETWORK";
      V.setTrack(c, 0);
      V.hud(env, hudX, hudY, title, null, null, "left");
      // A still frame offers nothing to tap, but it is simulated all the same.
      if (env.reduced) V.hud(env, env.W - hudX, hudY, null, "SIMULATED", null, "right");
      else V.hud(env, env.W - hudX, hudY, null, null, act, "right");
      return;
    }

    V.hud(env, hudX, hudY,
      "CORRELATION NETWORK  ·  " + state,
      hudLine,
      V.verb + " TO " + (stressed ? "CALM THE MARKET" : "SHOCK THE MARKET"),
      "right");
  }

  /* ---------- Loop -------------------------------------------------------- */

  function step() {
    var i;
    clock += STEP;
    regime();
    correlate();
    layout(RATE);
    for (i = 0; i < flash.length; i++) flash[i] *= 0.94;
    mst();

    for (i = 0; i < n; i++) nodes[i].flare *= 0.95;
    for (i = waves.length - 1; i >= 0; i--) {
      if (clock >= waves[i].at + WAVE_T) {
        nodes[waves[i].b].flare = 1;
        waves.splice(i, 1);
      }
    }
  }

  V.mount("network", {
    seed: seed,

    // The copy moves when the web font swaps in, and on a narrow screen the
    // network is placed against it. Re-place — not re-seed — once the fonts
    // settle; the layout eases to the new scale on its own.
    settle: place,

    /* Fixed steps on a real clock, so the display's refresh rate decides how
       often a frame is painted and not how fast the network moves. */
    frame: function (env) {
      if (!env.reduced) {
        acc += env.dt;
        var steps = 0;
        while (acc >= STEP && steps < 4) { step(); acc -= STEP; steps++; }
        if (steps === 4) acc = 0;
        lean(env);
      }
      draw(env);
      if (!env.reduced) pick(env);
    },

    /* A click shifts the regime. The shock starts at the pointed-at industry,
       or failing that at whichever one is nearest the click. */
    press: function (env, x, y) {
      var src = hov >= 0 && hovK > 0.3 ? hov : -1;
      if (src < 0) {
        var bd = Infinity;
        for (var i = 0; i < n; i++) {
          var dx = sxp[i] - x, dy = syp[i] - y, d = dx * dx + dy * dy;
          if (d < bd) { bd = d; src = i; }
        }
      }
      if (src < 0) return;
      shift(src, x, y, true);
    }
  });
})();
