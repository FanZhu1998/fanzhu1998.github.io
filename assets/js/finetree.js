/* =============================================================================
   Research background: a live fine tree — the classifier that won the thesis.

   Of the bank of classifiers run over the correlation-network features, the
   one that reached 91.7% was a fine tree: a CART decision tree allowed up to a
   hundred splits, so it grows deep and lopsided, pure branches stopping early
   and mixed ones splitting on until they run out of samples. That is what is
   drawn — not a diagram of a tree but a tree grown the way CART grows one, on
   fake data shaped like the real features.

   Three things move. The tree grows, root first, each split branching out of
   its parent a beat after the level above. Observations arrive at the root and
   are routed down — left or right at every split — to a leaf, which flashes
   the regime it predicts. And every so often the estimation window rolls: a
   subtree is pruned back to its parent and regrown as a different fit.

   Purity is the picture. Every node knows what share of the observations
   reaching it were bull regimes, and every branch is tinted by it: the trunk
   is the page's own blue, because at the root the classes are still mixed,
   and each split pushes its two children toward one class or the other, so
   the colour separates on the way down exactly as fast as the tree does.
   Under the leaves a skyline keeps the count — one bar a leaf, as tall as the
   leaf's support, bull above the line and bear below it — so a leaf that is
   pure stands on one side only, and a leaf the tree gave up on stands on
   both. That is the confusion matrix, laid out along the bottom of the thing
   that produced it.

   The visitor can read it and can break it. Pointing at a node lights the
   path that leads there and gives its rule; clicking a split rolls the window
   for that branch alone, which is withdrawn and refitted on the spot; a click
   anywhere else sends a burst of observations down from the root.
   ========================================================================== */

(function () {
  "use strict";

  var V = window.FZViz;
  if (!V) return;

  /* ---------- Tunables ---------------------------------------------------- */

  var D = 7;             // maximum depth — the "certain degree" a fine tree is held to
  var N = 480;           // observations at the root
  var MINLEAF = 4;       // CART minimum leaf size; what actually stops most branches
  var LEAF_PX = 9;       // canvas pixels per leaf, which sets the leaf budget
  var STAGGER = 0.42;    // seconds between one level branching and the next
  var GROW = 0.55;       // seconds for one edge to extend
  var RETRACT = 0.5;     // seconds for a pruned edge to withdraw
  var REFIT_LO = 11, REFIT_HI = 17;  // seconds between window rolls
  var ARRIVE = 1.05;     // seconds between observations reaching the root
  var EDGE_T = 0.24;     // seconds for an observation to travel one edge
  var PICK = 22;         // pixels within which a node answers the pointer
  var BURST = 12;        // observations one click sends down

  /* The thesis's own feature set: the topology of the minimum spanning tree
     and the moments of index returns. Ranges are only there to put plausible
     numbers on the split rule. */
  var FEATURES = [
    { name: "kruskal stress",  lo: 0.08, hi: 0.60 },
    { name: "density",         lo: 0.04, hi: 0.40 },
    { name: "max degree",      lo: 3,    hi: 12,  int: true },
    { name: "mean degree",     lo: 1.7,  hi: 2.6 },
    { name: "in-component",    lo: 2,    hi: 9,   int: true },
    { name: "return skew",     lo: -1.4, hi: 0.9 },
    { name: "return kurtosis", lo: 2.5,  hi: 8.5 },
    { name: "return variance", lo: 0.2,  hi: 3.1 }
  ];

  /* ---------- State ------------------------------------------------------- */

  var root = null;
  var nodes = [];        // pre-order, so a parent always precedes its children
  var walkers = [];      // observations in flight
  var pings = [];        // rings left by a click
  var prune = null;      // the subtree currently being regrown, if any
  var budgetAll = 40;    // leaves the whole tree is allowed
  var pt = [0, 0];       // scratch for bezier points

  /* The tree keeps its own clock. It only runs once the chart has actually
     been seen, so the growth happens in front of the visitor instead of being
     spent below the fold while they were still reading the section above. */
  var clock = 0, still = false;
  var nextRefit = 0, nextArrive = 0;
  var burst = 0, nextBurst = 0;

  var hov = null, shown = null, hovA = 0;
  var nScale = 1, scaled = false;
  var geo = { x0: 0, x1: 1, base: 0, bar: 16 };
  var leafCount = 0, deepest = 0;

  function rnd(a, b) { return a + Math.random() * (b - a); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function gini(p) { return 2 * p * (1 - p); }

  /* ---------- Geometry ---------------------------------------------------- */

  /* Same rule as the other backgrounds: placed against the harness's
     measurement of the real text box, so it holds wherever the copy reflows.
     Unlike the cloud and the sheet, though, a tree is a bounded object — its
     leaves are its edge — so the box stays inside the canvas rather than
     bleeding off it. */
  function plotRect(env) {
    // On a narrow screen the tree is a figure above the copy, not a backdrop
    // beside it. The harness says which and hands over the box.
    if (env.mode === "band") return V.bandRect(env, 1.45);
    var W = env.W, H = env.H;
    if (W < 760 || H < 260) return null;
    var k = env.keepOut;
    var edge = k ? k.x + k.w : W * 0.62;
    var x = Math.max(W * 0.54, edge + 56);
    var w = W - 40 - x;
    if (w < 240) return null;
    // Research details expand below this top band. Size the tree from the
    // measured introduction rather than the section's changing total height.
    var y = 40;
    var bottom = k ? k.y + k.h + 40 : H - 40;
    var h = Math.min(bottom - y, H - 80, w / 1.15, 380);
    if (h < 150) return null;
    return { x: x, y: y, w: w, h: h };
  }

  /* ---------- The tree ---------------------------------------------------- */

  function node(parent, n, p) {
    return {
      parent: parent,
      depth: parent ? parent.depth + 1 : 0,
      n: n,                    // observations reaching this node
      p: p,                    // share of them that are bull regimes
      left: null, right: null,
      feat: -1, thr: 0,
      f: 0.5,                  // share sent left
      x: 0, y: 0, tx: 0, ty: 0,
      born: 0, cutAt: 0,       // when its edge starts growing / withdrawing
      lit: 0, flash: 0,
      bar: 0                   // how far its skyline bar has risen, 0..1
    };
  }

  function canSplit(v) {
    return v.depth < D && v.n >= 2 * MINLEAF && gini(v.p) > 0.06;
  }

  /* One CART split. A feature and a threshold in its range, a share of the
     observations sent left, and the two children's bull fractions pushed apart
     while their weighted mean is preserved — which is what a real split does
     to class purity, and why a tree gets purer as it gets deeper. */
  function split(v, tBase, baseDepth) {
    var fi = (v.parent && v.parent.feat >= 0 && Math.random() < 0.3)
      ? v.parent.feat                                  // trees reuse features
      : (Math.random() * FEATURES.length) | 0;
    var F = FEATURES[fi];
    var f = rnd(0.28, 0.72);
    var g = rnd(0.14, 0.42) * (Math.random() < 0.5 ? 1 : -1);
    var nL = Math.max(MINLEAF, Math.round(v.n * f));
    var nR = Math.max(MINLEAF, v.n - nL);

    v.feat = fi;
    v.thr = F.lo + (F.hi - F.lo) * rnd(0.2, 0.8);
    v.f = nL / (nL + nR);
    v.left = node(v, nL, clamp(v.p - g * (1 - f), 0.02, 0.98));
    v.right = node(v, nR, clamp(v.p + g * f, 0.02, 0.98));

    var lvl = v.depth + 1 - baseDepth;
    v.left.born = tBase + lvl * STAGGER + rnd(0, STAGGER * 0.6);
    v.right.born = tBase + lvl * STAGGER + rnd(0, STAGGER * 0.6);
    // Branches spread out of the parent rather than dropping in from wherever
    // the layout will put them.
    v.left.x = v.right.x = v.x;
    v.left.y = v.right.y = v.y;
    v.bar = 0;
  }

  /* Grow a subtree under `sub` to a leaf budget. Best-first — the largest,
     most mixed node splits next — which is what makes a fitted tree lopsided:
     a pure branch stops at depth two while a mixed one runs to the limit. */
  function grow(sub, budget, tBase) {
    var open = canSplit(sub) ? [sub] : [];
    var count = 1;
    while (open.length && count < budget) {
      var bi = 0, bs = -1;
      for (var i = 0; i < open.length; i++) {
        var s = open[i].n * gini(open[i].p);
        if (s > bs) { bs = s; bi = i; }
      }
      var v = open.splice(bi, 1)[0];
      split(v, tBase, sub.depth);
      count++;
      if (canSplit(v.left)) open.push(v.left);
      if (canSplit(v.right)) open.push(v.right);
    }
  }

  function collect() {
    nodes.length = 0;
    (function walk(v) {
      nodes.push(v);
      if (v.left) { walk(v.left); walk(v.right); }
    })(root);
  }

  function leavesUnder(v) {
    return v.left ? leavesUnder(v.left) + leavesUnder(v.right) : 1;
  }

  function deepestUnder(v) {
    return v.left ? Math.max(deepestUnder(v.left), deepestUnder(v.right)) : v.depth;
  }

  /* ---------- Layout ------------------------------------------------------ */

  /* Leaves evenly across the box in tree order, every split centred over its
     children, depth down the box. Targets only: positions ease toward them, so
     a regrown subtree with a different leaf count makes the rest of the tree
     move over rather than jump. The skyline takes a strip along the bottom,
     so the leaves stop short of it. */
  function layout(env, R) {
    var i, L = 0, deep = 0;
    for (i = 0; i < nodes.length; i++) {
      if (!nodes[i].left) L++;
      if (nodes[i].depth > deep) deep = nodes[i].depth;
    }
    leafCount = L;
    deepest = deep;

    var band = env.mode === "band";
    var bar = band ? 9 : 16;          // tallest a skyline bar may stand, each way
    var gap = band ? 13 : 20;         // …and the air between it and the leaves
    var x0 = R.x + 8, x1 = R.x + R.w - 8;
    // The root hangs a little below the top of the box: the caption and the
    // reading share the strip above it, and the root can sit under either.
    var yTop = R.y + (band ? 24 : 28), yBot = R.y + R.h - 3 - 2 * bar - gap;
    var dy = (yBot - yTop) / Math.max(deep, 3);

    geo.x0 = x0; geo.x1 = x1; geo.bar = bar;
    geo.base = yBot + gap + bar;

    // Reversed pre-order puts every child before its parent.
    var slot = L - 1;
    for (i = nodes.length - 1; i >= 0; i--) {
      var v = nodes[i];
      v.ty = yTop + v.depth * dy;
      if (!v.left) {
        v.tx = L > 1 ? x0 + (x1 - x0) * (slot / (L - 1)) : (x0 + x1) / 2;
        slot--;
      } else {
        v.tx = (v.left.tx + v.right.tx) / 2;
      }
    }
  }

  function ease(k) {
    for (var i = 0; i < nodes.length; i++) {
      var v = nodes[i];
      v.x += (v.tx - v.x) * k;
      v.y += (v.ty - v.y) * k;
    }
  }

  /* ---------- Life -------------------------------------------------------- */

  /* How much of the edge into `v` is there: growing out of its parent, or
     withdrawing back into it. */
  function grown(v, t) {
    if (still) return 1;
    if (v.cutAt) return clamp(1 - (t - v.cutAt) / RETRACT, 0, 1);
    return clamp((t - v.born) / GROW, 0, 1);
  }

  /* The window rolls: a subtree is cut back to its parent, deepest branches
     first, and regrown from that node. Left to itself the tree picks one a
     level or three down; the visitor can name any split, the root included. */
  function startPrune(t, sub) {
    var i;
    if (!sub) {
      var pick = [];
      for (i = 0; i < nodes.length; i++) {
        var v = nodes[i];
        if (v.left && v.depth >= 1 && v.depth <= 3 && leavesUnder(v) >= 3) pick.push(v);
      }
      if (!pick.length) return false;
      sub = pick[(Math.random() * pick.length) | 0];
    }
    if (!sub.left) return false;
    var deep = deepestUnder(sub);

    (function cut(v) {
      if (!v.left) return;
      v.left.cutAt = v.right.cutAt = t + (deep - v.depth - 1) * 0.09;
      cut(v.left); cut(v.right);
    })(sub);

    // Anything routed into the subtree has nowhere to go.
    for (i = walkers.length - 1; i >= 0; i--) {
      if (walkers[i].path.indexOf(sub) >= 0) walkers.splice(i, 1);
    }

    /* The refit may come back a little bushier or a little barer, but the
       tree as a whole stays inside the leaves there is room to draw. */
    var mine = leavesUnder(sub);
    var rest = leavesUnder(root) - mine;
    var want = sub === root ? budgetAll : mine + Math.round(rnd(-3, 4));
    prune = {
      node: sub,
      swapAt: t + (deep - sub.depth - 1) * 0.09 + RETRACT + 0.05,
      budget: clamp(want, 2, Math.max(2, budgetAll + 4 - rest))
    };
    return true;
  }

  function finishPrune(t) {
    var sub = prune.node;
    sub.left = sub.right = null;
    sub.feat = -1;
    grow(sub, prune.budget, t);
    collect();
    prune = null;
    nextRefit = t + rnd(REFIT_LO, REFIT_HI);
  }

  /* One observation: routed from the root, left or right at each split in
     proportion to the split, as far as the grown tree goes. */
  function spawn(t) {
    var path = [root], v = root;
    while (v.left) {
      var c = Math.random() < v.f ? v.left : v.right;
      if (c.cutAt || grown(c, t) < 1) break;
      path.push(c);
      v = c;
    }
    if (path.length < 2) return;
    path[1].lit = 1;
    walkers.push({ path: path, i: 0, u: 0 });
  }

  function advance(dt) {
    for (var k = walkers.length - 1; k >= 0; k--) {
      var w = walkers[k];
      w.u += dt / EDGE_T;
      while (w.u >= 1) {
        w.u -= 1;
        w.i++;
        if (w.i >= w.path.length - 1) {
          var leaf = w.path[w.path.length - 1];
          leaf.flash = 1;
          leaf.lit = 1;
          walkers.splice(k, 1);
          break;
        }
        w.path[w.i + 1].lit = 1;
      }
    }
  }

  function decay(dt, t) {
    var kl = Math.exp(-dt * 2.4), kf = Math.exp(-dt * 2.2);
    var kb = 1 - Math.exp(-dt * 5);
    for (var i = 0; i < nodes.length; i++) {
      var v = nodes[i];
      v.lit *= kl;
      v.flash *= kf;
      // A leaf's bar stands up once its branch has arrived, and goes down
      // with the branch when the window rolls.
      var up = !v.left && !v.cutAt && grown(v, t) >= 1 ? 1 : 0;
      v.bar += (up - v.bar) * kb;
    }
  }

  /* ---------- Pointer ----------------------------------------------------- */

  /* The node under the pointer: the nearest one that has finished growing,
     within reach. The one already held is preferred, so the choice does not
     flicker between two neighbours on a crowded bottom row. */
  function point(env, t) {
    var P = env.pointer;
    var best = null;
    if (P.hot) {
      var bd = PICK * PICK, i, v, dx, dy, d;
      if (hov && !hov.cutAt && nodes.indexOf(hov) >= 0) {
        dx = hov.x - P.rx; dy = hov.y - P.ry;
        d = dx * dx + dy * dy;
        if (d < (PICK + 8) * (PICK + 8)) { best = hov; bd = d * 0.55; }
      }
      for (i = 0; i < nodes.length; i++) {
        v = nodes[i];
        if (v.cutAt || grown(v, t) < 1) continue;
        dx = v.x - P.rx; dy = v.y - P.ry;
        d = dx * dx + dy * dy;
        if (d < bd) { bd = d; best = v; }
      }
    }
    hov = best;
    if (hov) shown = hov;
    hovA += ((hov ? 1 : 0) - hovA) * (1 - Math.exp(-env.dt * 12));
    if (hovA < 0.01 && !hov) { hovA = 0; shown = null; }
    if (shown && (shown.cutAt || nodes.indexOf(shown) < 0)) { shown = hov; }
  }

  /* ---------- Draw -------------------------------------------------------- */

  /* A point on the link from P to C: a cubic with vertical tangents, so every
     branch leaves its parent straight down and arrives at its child the same
     way — the way a drawn tree does. */
  function bez(P, C, u, out) {
    var ym = (P.y + C.y) / 2, v = 1 - u;
    var a = v * v * v, b = 3 * v * v * u, c = 3 * v * u * u, d = u * u * u;
    out[0] = (a + b) * P.x + (c + d) * C.x;
    out[1] = a * P.y + (b + c) * ym + d * C.y;
    return out;
  }

  // Where a walker was `back` edges ago, for its tail. False once that is
  // before it set out.
  function trailAt(w, back, out) {
    var u = w.u - back, i = w.i;
    while (u < 0 && i > 0) { i--; u += 1; }
    if (u < 0) return false;
    bez(w.path[i], w.path[i + 1], u, out);
    return true;
  }

  function link(ctx, P, v, g) {
    ctx.beginPath();
    ctx.moveTo(P.x, P.y);
    if (g >= 1) {
      var ym = (P.y + v.y) / 2;
      ctx.bezierCurveTo(P.x, ym, v.x, ym, v.x, v.y);
    } else {
      for (var s = 1; s <= 8; s++) {
        bez(P, v, g * s / 8, pt);
        ctx.lineTo(pt[0], pt[1]);
      }
    }
  }

  /* The colour of a node: the page's blue while the classes are mixed, and
     more of one class's own colour the purer it gets. */
  function toneOf(env, v) {
    var lean = v.p >= 0.5 ? (v.p - 0.5) * 2 : (0.5 - v.p) * 2;
    return V.mix(env.palette.accent, env.palette[v.p >= 0.5 ? "bull" : "bear"],
                 Math.pow(lean, 1.3) * 0.86);
  }

  function draw(env, R, t) {
    var ctx = env.ctx;
    // Deep navy on white needs more alpha than pale blue on near-black.
    var boost = env.light ? 1.4 : 1;
    var show = V.smooth(env.intro / 0.5);
    var i, j, v, g, P, tone, lw;

    /* --- the skyline: what each leaf is standing on ----------------------- */
    var big = 1;
    for (i = 0; i < nodes.length; i++) {
      if (!nodes[i].left && nodes[i].n > big) big = nodes[i].n;
    }
    nScale += (big - nScale) * (scaled && !still ? 1 - Math.exp(-env.dt * 3) : 1);
    scaled = true;

    var pitch = leafCount > 1 ? (geo.x1 - geo.x0) / (leafCount - 1) : 12;
    var bw = clamp(pitch * 0.46, 1.5, 4);

    ctx.strokeStyle = env.rgba("muted", 0.24 * boost * show);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(geo.x0 - 6, geo.base + 0.5);
    ctx.lineTo(geo.x1 + 6, geo.base + 0.5);
    ctx.stroke();

    /* Heights on a log scale. Leaf support runs from the minimum leaf size to
       a quarter of the sample, and on a linear one the single biggest leaf
       would flatten every other bar into the baseline. */
    var lg = Math.log(1 + nScale);
    for (i = 1; i < nodes.length; i++) {
      v = nodes[i];
      if (v.bar < 0.02) continue;
      var sc = Math.log(1 + v.n) / lg;
      if (sc > 1) sc = 1;
      var ba = (0.56 + 0.4 * v.flash + (v === hov ? 0.3 : 0)) * (env.light ? 1.15 : 1);
      var up = geo.bar * sc * v.p * v.bar, dn = geo.bar * sc * (1 - v.p) * v.bar;
      ctx.fillStyle = env.rgba("bull", ba);
      ctx.fillRect(v.x - bw / 2, geo.base - up, bw, up);
      ctx.fillStyle = env.rgba("bear", ba);
      ctx.fillRect(v.x - bw / 2, geo.base + 1, bw, dn);
    }

    /* --- edges, tinted by class and weighted by sample count -------------- */
    /* The trunk carries the tree and the fine structure fades toward the
       leaves; the upper branches get a soft stroke under the crisp one, and a
       routed observation lights the edges it takes. */
    env.add();
    for (i = 1; i < nodes.length; i++) {
      v = nodes[i];
      g = grown(v, t);
      if (g <= 0) continue;
      P = v.parent;
      tone = toneOf(env, v);
      lw = 0.6 + 2.0 * Math.sqrt(v.n / N);

      link(ctx, P, v, g);
      if (lw > 1.15) {
        ctx.strokeStyle = env.rgba(tone, (env.light ? 0.07 : 0.11) + v.lit * 0.12);
        ctx.lineWidth = lw + 5;
        ctx.stroke();
      }
      ctx.strokeStyle = env.rgba(tone, (0.24 + 0.36 * (1 - v.depth / D)) * boost + v.lit * 0.5);
      ctx.lineWidth = lw;
      ctx.stroke();
    }

    /* --- the path to the node in hand ------------------------------------- */
    var hn = hovA > 0.02 ? shown : null;
    if (hn) {
      for (v = hn; v.parent; v = v.parent) {
        link(ctx, v.parent, v, grown(v, t));
        ctx.strokeStyle = env.rgba("accent-hi", (env.light ? 0.12 : 0.2) * hovA);
        ctx.lineWidth = 7;
        ctx.stroke();
        ctx.strokeStyle = env.rgba(env.light ? "accent-hi" : "ink", 0.9 * hovA);
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }

    /* --- nodes ------------------------------------------------------------ */
    env.glow("accent-hi", root.x, root.y, 13, 0.6 * show);
    ctx.fillStyle = env.rgba("accent-hi", 0.9 * boost * show);
    ctx.beginPath();
    ctx.arc(root.x, root.y, 2.8, 0, 6.2832);
    ctx.fill();

    for (i = 1; i < nodes.length; i++) {
      v = nodes[i];
      g = grown(v, t);
      if (g <= 0) continue;

      if (g < 1) {
        // The growing tip.
        bez(v.parent, v, g, pt);
        env.glow("accent-hi", pt[0], pt[1], 7, 0.5);
        ctx.fillStyle = env.rgba("accent-hi", 0.7 * boost);
        ctx.beginPath();
        ctx.arc(pt[0], pt[1], 1.5, 0, 6.2832);
        ctx.fill();
        continue;
      }

      tone = toneOf(env, v);

      if (v.left) {
        // A split.
        ctx.fillStyle = env.rgba(tone, (0.5 + v.lit * 0.5) * boost);
        ctx.beginPath();
        ctx.arc(v.x, v.y, 1.5 + 1.1 * Math.sqrt(v.n / N), 0, 6.2832);
        ctx.fill();
        continue;
      }

      /* A leaf: bull filled, bear a ring. The two classes are told apart by
         form as well as by colour, so the tree still reads to an eye that
         cannot separate the green from the coral. Purer leaves read
         stronger. */
      var bull = v.p >= 0.5;
      var purity = bull ? v.p : 1 - v.p;
      var a = (0.45 + 0.50 * purity) * boost + v.flash * 0.3;
      if (v.flash > 0.03) env.glow(bull ? "bull" : "bear", v.x, v.y, 8 + 10 * v.flash, 0.75 * v.flash);
      ctx.beginPath();
      ctx.arc(v.x, v.y, 2.2 + v.flash * 2.4, 0, 6.2832);
      if (bull) {
        ctx.fillStyle = env.rgba("bull", a);
        ctx.fill();
      } else {
        ctx.strokeStyle = env.rgba("bear", a);
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
    }

    /* --- observations in flight ------------------------------------------- */
    for (i = 0; i < walkers.length; i++) {
      var w = walkers[i];
      for (j = 6; j >= 1; j--) {
        if (!trailAt(w, j * 0.12, pt)) continue;
        ctx.fillStyle = env.rgba("accent-hi", 0.5 * (1 - j / 7) * boost);
        ctx.beginPath();
        ctx.arc(pt[0], pt[1], 2.1 - j * 0.24, 0, 6.2832);
        ctx.fill();
      }
      bez(w.path[w.i], w.path[w.i + 1], w.u, pt);
      env.glow("accent-hi", pt[0], pt[1], 12, 0.8);
      ctx.fillStyle = env.rgba(env.light ? "accent-hi" : "ink", 0.96);
      ctx.beginPath();
      ctx.arc(pt[0], pt[1], 2.3, 0, 6.2832);
      ctx.fill();
    }

    /* --- what a click leaves behind --------------------------------------- */
    for (i = pings.length - 1; i >= 0; i--) {
      var q = pings[i];
      q.age += env.dt;
      var qu = q.age / 0.85;
      if (qu >= 1) { pings.splice(i, 1); continue; }
      ctx.strokeStyle = env.rgba("accent-hi", 0.75 * (1 - qu) * (1 - qu) * boost);
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(q.x, q.y, 4 + 38 * V.smooth(qu), 0, 6.2832);
      ctx.stroke();
    }

    if (hn) {
      ctx.strokeStyle = env.rgba("accent-hi", 0.85 * hovA * boost);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(hn.x, hn.y, 7, 0, 6.2832);
      ctx.stroke();
    }
    env.norm();

    /* Keep the tree off the copy. Measured against the real text box, so it
       genuinely is not there rather than being washed out behind it. */
    V.softErase(ctx, env.keepOut, 12, 54);

    caption(env, R);

    /* --- labels ----------------------------------------------------------- */
    ctx.save();
    V.setFont(ctx, 8, 500);
    V.setTrack(ctx, 0.9);
    ctx.textBaseline = "alphabetic";

    // The regime a leaf has just called.
    if (R.w > 360) {
      ctx.textAlign = "center";
      for (i = 1; i < nodes.length; i++) {
        v = nodes[i];
        if (v.left || v.flash < 0.05) continue;
        ctx.fillStyle = env.rgba(v.p >= 0.5 ? "bull" : "bear", Math.min(1, v.flash * 0.95 * boost));
        ctx.fillText(v.p >= 0.5 ? "BULL" : "BEAR", v.x, v.y + 13);
      }
    }

    // Which side of the skyline is which. On a band there is no margin to
    // put it in, and the flashing leaves say the same thing.
    if (env.mode !== "band" && geo.x1 + 40 < env.W) {
      ctx.textAlign = "left";
      ctx.fillStyle = env.rgba("bull", 0.8 * show);
      ctx.fillText("BULL", geo.x1 + 12, geo.base - 4);
      ctx.fillStyle = env.rgba("bear", 0.8 * show);
      ctx.fillText("BEAR", geo.x1 + 12, geo.base + 11);
    }
    V.setTrack(ctx, 0);
    ctx.restore();

    /* --- the rule at the node in hand ------------------------------------- */
    if (hn) {
      var bullish = hn.p >= 0.5;
      var share = Math.round((bullish ? hn.p : 1 - hn.p) * 100);
      var count = hn.n + " OBS  ·  " + share + "% " + (bullish ? "BULL" : "BEAR");
      var lines;
      if (hn.left) {
        var F = FEATURES[hn.feat];
        lines = [F.name.toUpperCase() + " ≤ " + (F.int ? Math.round(hn.thr) : hn.thr.toFixed(2)), count];
      } else {
        lines = ["CALLS " + (bullish ? "BULL" : "BEAR"), count];
      }
      /* A tree this dense has no clear ground beside any one node, and a plate
         laid over its neighbours hides the very thing the visitor would point
         at next. So the reading goes in the empty corner opposite the caption,
         and the ring and the lit path say which node it belongs to. */
      V.tip(env, R.x + R.w, R.y - (env.mode === "band" ? 12 : 32), lines, hovA,
            hn.left ? "accent" : bullish ? "bull" : "bear", { corner: "tr" });
    }
  }

  /* The caption stands in the strip above the root, at the left, and the
     reading in the same strip at the right. Where the root itself ends up
     depends on how lopsided the fit is, so neither is allowed down into the
     tree. On a band, where there is no strip to spare, the caption is one
     line split across the two top corners. */
  function caption(env, R) {
    var hint = V.hint(env, "READ A SPLIT", "% A SPLIT TO RE-FIT IT");
    if (env.mode === "band") {
      V.hud(env, R.x + 2, R.y + 6, "FINE TREE", null, null, "left");
      // The reading takes this corner while there is one; the hint steps aside.
      V.hud(env, R.x + R.w - 2, R.y + 6, null, null, hint, "right", false, 1 - hovA);
      return;
    }
    V.hud(env, R.x + 2, R.y - 26,
      "FINE TREE",
      "SIMULATED  ·  " + leafCount + " LEAVES  ·  DEPTH " + deepest,
      hint,
      "left");
  }

  /* ---------- Spec -------------------------------------------------------- */

  V.mount("finetree", {
    seed: function (env) {
      var R = plotRect(env);
      still = env.reduced;
      clock = 0;
      root = node(null, N, 0.56);
      root.born = 0;
      // The leaf budget follows the width on show, so a wide screen gets a
      // full fine tree and a phone band gets one that still has room to read.
      budgetAll = R ? clamp(Math.round(R.w / LEAF_PX), 18, 60) : 40;
      grow(root, budgetAll, 0);
      collect();
      if (R) { layout(env, R); ease(1); }
      if (still) for (var i = 0; i < nodes.length; i++) nodes[i].bar = nodes[i].left ? 0 : 1;

      walkers.length = 0;
      pings.length = 0;
      prune = null;
      hov = shown = null; hovA = 0;
      burst = 0;
      scaled = false;
      nextArrive = 2.5;
      nextRefit = D * STAGGER + rnd(REFIT_LO, REFIT_HI);
    },

    frame: function (env) {
      var R = plotRect(env);
      env.hot = R ? { x: R.x - 12, y: R.y - 12, w: R.w + 24, h: R.h + 24 } : null;
      if (!R) return;            // no room to draw is no reason to simulate
      still = env.reduced;
      var dt = env.dt;
      var live = !still && env.intro > 0;
      if (live) clock += dt;
      var t = clock;

      if (live) {
        if (!prune && t >= nextRefit) {
          if (!startPrune(t, null)) nextRefit = t + rnd(REFIT_LO, REFIT_HI);
        }
        if (prune && t >= prune.swapAt) finishPrune(t);
        if (!prune && t >= nextArrive) {
          spawn(t);
          nextArrive = t + ARRIVE * rnd(0.8, 1.25);
        }
        while (burst > 0 && t >= nextBurst) {
          spawn(t);
          burst--;
          nextBurst += 0.085;
        }
        advance(dt);
        decay(dt, t);
      }

      layout(env, R);
      ease(still ? 1 : 1 - Math.exp(-dt * 6));
      point(env, t);
      draw(env, R, t);
    },

    /* A click on a split rolls the window for that branch: it is cut back and
       refitted where it stands. A click anywhere else is a batch of new
       observations at the root. */
    press: function (env, x, y) {
      if (!root || still) return;
      var reach = env.pointer.touch ? 34 : PICK + 4;
      var pick = null, bd = reach * reach;
      for (var i = 0; i < nodes.length; i++) {
        var v = nodes[i];
        if (!v.left || v.cutAt || grown(v, clock) < 1) continue;
        var dx = v.x - x, dy = v.y - y, d = dx * dx + dy * dy;
        if (d < bd) { bd = d; pick = v; }
      }
      if (pick && !prune && startPrune(clock, pick)) {
        pings.push({ x: pick.x, y: pick.y, age: 0 });
        return;
      }
      if (burst <= 0) nextBurst = clock;
      burst = Math.min(burst + BURST, BURST * 3);
      pings.push({ x: root.x, y: root.y, age: 0 });
    }
  });
})();
