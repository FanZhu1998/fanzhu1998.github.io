# fanzhu1998.github.io

Personal site for **Fan Zhu** — Associate Portfolio Manager at an asset management firm.

**Live:** https://fanzhu1998.github.io/

## Disclosures

This is a personal professional portfolio and educational website. Views expressed
are my own and do not represent the views of, or imply endorsement by, any current
or former employer.

Content is provided for informational and educational purposes and does not
constitute investment, legal, or tax advice, a recommendation, or an offer or
solicitation to buy or sell securities. No investment advisory services are offered
through this website.

Animated backgrounds use synthetic data and simplified models for illustration;
they do not display live market data, client holdings, or actual investment
performance. In the animation documentation below, **live** means generated in
the browser as the page runs. Academic research results describe historical
experiments and should not be interpreted as investment returns or assurances of
future predictive accuracy. The animated research background illustrates the
method; it does not reproduce the fitted thesis model or its reported results.

---

## Stack

No framework, no build step, no dependencies. Static HTML, CSS and vanilla JS,
served directly by GitHub Pages.

```
index.html               the whole site — one page, eight sections
assets/css/style.css     design tokens + all styles (light & dark)
assets/css/liquid-glass.css  the glass tiles — an optional layer over style.css
assets/js/main.js        theme toggle, nav, scroll-spy, reveals, email assembly, scroll and pointer polish
assets/js/research.js    the research heatmap — narrow-screen selector and the readout under it
assets/js/network.js     hero canvas — live minimum spanning tree
assets/js/viz-core.js    shared harness for canvas backgrounds (FZViz.mount) — lifecycle, pointer, captions
assets/js/frontier.js    about canvas — live mean-variance efficient frontier
assets/js/sensitivity.js experience canvas — live delta-gamma sensitivity spider
assets/js/volsurface.js  live SSVI implied volatility surface — parked (commented out in index.html)
assets/js/finetree.js    research canvas — live fine tree classifier
assets/js/neural.js      toolkit canvas — a neural network, training
assets/js/pipeline.js    building canvas — the pipeline as a Sankey, validation matrices included
assets/favicon.svg       monogram + node-pair mark
.nojekyll                serve files as-is, skip Jekyll processing
```

Edit a file, commit, push. That is the entire deploy process.

## The hero animation

The background of the hero is not decoration. It is a live correlation network
over the 49 Fama–French industry portfolios, driven by a small simulated factor
model, and it behaves the way the thesis says a real one does.

**The model.** Each industry loads on three factors: a market factor with weight
`lambda`, a sector factor that takes whatever variance the market factor leaves,
and a slowly rotating style factor that keeps the structure evolving so the
network never settles. Sectors also carry fixed affinities to each other, and
every pair carries a fixed idiosyncratic term — so a sector is a cluster with
real internal structure, not a blob of interchangeable points.

**The regime.** `lambda` is driven by a two-state process that flips between calm
and stress. Stress arrives fast, leaves slowly, and does not last as long as calm
does. When it hits, every correlation rises at once: sector structure gets
crowded out, the web of strong pairs densifies, and the tree collapses toward a
single hub. Onnela et al. measured exactly that on real data — the spanning tree
shrinks in a crash.

**The geometry is the correlation matrix.** Correlations become distances the way
the thesis does it, `d = sqrt(2(1 - rho))`, and the layout is a stress
majorisation (SMACOF) embedding of those distances, taking a fraction of each
solver step per frame. So the network physically contracts when correlations rise
and sprawls back into sector clusters when they fall — the movement you see *is*
the regime shifting, not an animation played over it.

The embedding is in **three dimensions**, turning slowly. Forty-nine points fit
their distances far better in a volume than on a plane — less of what is on
screen is the embedding's own error — and depth is what makes it read as a
constellation: nodes and links are graded by how near they are and drawn back
to front, and the whole thing leans a few degrees toward the pointer.

Drawn each frame:

- the **faint web** of the strongest pairwise correlations, thresholded by a
  histogram that holds the edge count near a target as correlations move;
- the **minimum spanning tree** over `d` (Prim's algorithm) as the bright
  backbone, brighter where the correlation is stronger, each edge a wide soft
  stroke under a crisp one so it glows;
- a **flash** on every edge the tree has just rewired — the topology visibly
  reorganising;
- **node radius** by MST degree, the centrality measure the thesis uses;
- a **halo** on the dominant hub that swells with `lambda`, and on each regime
  shift a **shockwave** and a **wave along the tree**: a bead on every edge,
  leaving each node as the one before arrives, out from the industry that took
  the shock. That is how a shock travels through a market — along its
  strongest links.

Stress is the one thing drawn off the page's blue: the rewiring edges, the
wave and the glow under the hub take the loss colour while the regime is
stressed, so the state reads at a glance (see *Colour*).

**In the hand.** Pointing at an industry rings it, picks out its tree links,
names the neighbours at the far end of them, and puts up a plate — what it is,
its sector and degree, and the industry it is moving with most, straight off
the correlation matrix. A click shifts the regime on the spot, the shock
starting at the pointed-at industry or the one nearest the click. A three-line
caption says what the chart is, that it is simulated, the mean correlation as
it stands, and what a click will do. On the first visit the tree lights
outward from its hub, one edge at a time.

Nodes reaching degree ≥ 5 get labelled. At n = 49 a frame costs roughly ten
thousand pair operations, about a hundred canvas paths and fifty stamps of a
cached glow sprite; the node count drops to 34 and 24 on narrower screens. The simulation runs in fixed 1/60 s steps on a real
clock, so a 120Hz screen paints more often without running it faster, and phones
and tablets paint at ~30fps taking two steps a frame. On narrow screens the copy
spans the full width, so the network moves into the clear band above it — see
*Band mode* under Canvas backgrounds. It pauses when scrolled out of view or
when the tab is hidden, and renders a single settled frame under
`prefers-reduced-motion` or data saver.

## The about-section background

The same idea as the hero, applied to the other half of the job: a live
mean-variance efficient frontier, drawn full bleed behind "Between the model and
the trade" the way the hero network is drawn behind the name. The canvas runs the
whole section underneath, a scrim in the stylesheet knocks it back where the copy
sits, and `.wrap` rides over both — the section is marked `.section--viz` and the
layering, the scrim and the fade into the cards come with it.

Eight assets carry returns from a two-factor covariance model,
`Sigma = gamma * L L' + diag(delta^2)`, which is positive definite by
construction — so the solve underneath it cannot blow up. Every frame it solves
`Sigma [a b] = [1 mu]` by Gauss-Jordan and reads the closed form off the
standard scalars:

```
A = 1'a,  B = 1'b,  C = mu'b,  D = AC - B^2
sigma^2(m) = (A m^2 - 2B m + C) / D
w(m)       = g + h m,   g = (C a - B b)/D,  h = (A b - B a)/D
```

So the curve is the exact minimum-variance hyperbola rather than a fitted one,
and `w(m)` gives the **real weight vector** behind any point on it — which is
what the scatter is built from. At rest the weights are not drawn: moving along
the curve is re-weighting the book, but a bar stack in the corner said that at
the cost of the chart being minimal, and at rest the chart is better off
minimal. They are drawn while the visitor has the portfolio in hand (below),
which is the one moment that question is actually being asked.

- The **upper branch is bright** because it is the part that is actually
  efficient. The lower branch is dim because it is not.
- The **scatter** is a fixed set of portfolios, each one a frontier portfolio at
  some target return pushed off the curve by a fixed deviation. The deviation is
  de-meaned, so weights still sum to one exactly, and a zero deviation lands on
  the curve — which makes the frontier the scatter's true left boundary rather
  than a line drawn near it. Sampling around equal weight instead never reaches
  the low-return end and leaves the bullet with no nose. Each portfolio is lit
  by the return it earns for its risk next to the best on offer, in six
  brightness buckets, so the cloud is brightest along the efficient edge and
  around the tangency portfolio — where it should be.
- The **tangency portfolio** is solved for against a drifting risk-free rate —
  pinned below the minimum-variance return, so it always lands on the efficient
  branch — and marked on the curve. The capital market line through it is
  deliberately *not* drawn at rest: a straight line cutting across the picture
  fights the curve rather than supporting it. It fades in only while the
  pointer is on the chart, where it is worth its place — it is what makes the
  tangency portfolio the tangency portfolio.
- **Four fainter frontiers** shadow the bright one: the same covariance,
  re-solved against expected returns that have each been nudged by a little
  estimation error. They never sit still and they never agree, and the band
  they sweep out is how much of the curve is signal. The elimination that
  solves for the frontier carries their right-hand sides along with it, so
  they cost a few dozen flops each.
- Loadings, idiosyncratic variances, expected returns and the systemic weight
  `gamma` all drift on slow incommensurate sines. As `gamma` rises the bullet
  narrows and the frontier flattens — diversification stops paying, the same way
  the hero network contracts toward one hub when correlations rise.

**In the hand.** The travelling portfolio stops sweeping and follows the
pointer's height — the return being asked for — along the efficient branch,
and the book behind it is drawn beside it: `w(m)`, one bar an asset, long above
the line and short below it in the loss colour. Moving the pointer is
re-weighting the book, and this is where that can be watched; the glyph sits up
and to the left of the portfolio, the side of the frontier nothing can reach,
so there is never anything under it. The minimum-variance and tangency points
are named while the pointer is there. A click **re-estimates**: every expected
return is handed a fresh error, which arrives in a third of a second and wears
off over several, and the frontier that was there a moment ago is left behind
as a dashed ghost to measure the move by.

The plot box runs past both the top and the right of the canvas, so the cloud
bleeds off those edges instead of ending on hard cuts, and so the curve has room
to spread horizontally — which is what makes its bend legible rather than leaving
it a near-vertical climb. The travelling dot's sweep is capped at what is
actually on screen, or it would spend part of every cycle out of sight.

How much of each branch is shown decides what the silhouette reads as. The
minimum-variance point is a *vertical tangent*, so showing the inefficient branch
symmetrically turns the nose into a rounded protrusion; keeping it to a sliver
(`mMv - 0.06 rng` against `mMv + 1.36 rng` above) leaves a frontier that rises
out of the bottom left instead, which is both the more elegant shape and the one
people actually draw. The upper bound is extended to compensate, so trimming the
band does not stretch the curve vertically and steepen it.

Below 1024px it is a figure above the section head rather than a backdrop beside
it — see *Band mode* under Canvas backgrounds.

**Cost.** The scatter is the only expensive part — a thousand-odd portfolios,
each a K² quadratic form. It is rendered into an offscreen layer a few times a
second rather than every frame — one fill per brightness bucket, so the whole
cloud is six — and blitted with an affine correction
that maps the window it was drawn in onto the window showing now, so the cloud
stays registered to the curve however the view drifts. Everything that has to be
smooth — the curve, the dot and the comet — is a few dozen operations and runs
every frame. Density follows the area on show, so a wide screen does not
get a sparse dusting and a small one does not pay for points nobody sees.

One trap worth naming, because it cost a round: the view window has a *target*
and an *eased current value*, and they are deliberately separate. The target is
only recomputed when the scatter is, a few times a second; the easing has to run
every single frame. Easing inside the scatter refresh instead makes the whole
frame — and with it the nose of the curve, its sharpest feature — step about
eight times a second rather than move, which reads as a wobble.

## The experience-section background

The shape of the daily Rates/FX sensitivity run, behind "From risk analytics to
portfolio construction". Three legs, every one pinned through the origin — a
sensitivity ladder is a *change* in PnL against a *shock*, so at zero shock
nothing has moved and every factor crosses there. That pinch with the curves
fanning out either side is what makes it a spider.

```
PnL_f(s) = delta_f . s  +  1/2 gamma_f . s^2  +  1/6 speed_f . s^3
```

The first two terms are the delta-gamma approximation the risk engine reports.
The cubic is a deliberate third-order addition: a pure quadratic is perfectly
symmetric about its vertex and real revaluation ladders never are, because gamma
itself moves as the shock gets larger.

Each leg is a **deliberate archetype rather than a random draw** — three curves
that each say something beat a dozen that blur together:

| leg | coefficients | shape | book |
| --- | --- | --- | --- |
| `STRADDLE` | `δ≈0, γ≫0` | U | well hedged, long convexity |
| `CUBIC` | `δ≈0, γ≈0, speed` dominant | `s³` — flat middle, opposite wings | convexity that changes sign across the range |
| `STRUCTURED` | base + 3 smoothed digitals | plateaus and changes of curvature | optionality with strikes across the range |

Each leg carries its own step of the accent ramp, which happens to have exactly
three of them — so the legs are told apart by shade rather than by a legend, and
the ramp reads as an ordered ramp in both themes (light-to-dim in the dark one,
dark-to-light in the light one). The alphas lift the dimmer end so all three
carry equally.

`STRUCTURED` is the complicated one, and it is the only leg that needs more than
a polynomial: three `tanh` terms at drifting strikes, re-based so the leg still
passes through the origin. Nothing lower order reproduces a real ladder with
strikes scattered across it.

A **hedge dial** drifts from well hedged toward directional and back. It moves
`STRUCTURED`'s directional component, which is the honest place for it — hedging
changes directional exposure, not the convexity you were sold. A marker sweeps
the shock axis and drops a dot where it cuts each leg, the way a ladder is read
off at a given shock; with the pointer on the chart, the marker is the pointer.

**What the reading is for.** One leg is in focus — whichever is moving most at
the marker, or whichever the visitor points at — and it carries two things the
others do not. It is washed toward the zero line, in its own tone where it
gains and in the loss colour where it gives it back. And it carries a dashed
second curve: its own delta and gamma, measured numerically at the origin, and
nothing else. That is the delta-gamma approximation of the very same leg. Where
the dashes leave the solid line the approximation has stopped being the book,
and the gap between them at the marker is drawn in the loss colour, because
that gap is the number a risk run gets wrong. `STRADDLE` barely has one.
`CUBIC` is nothing but. The dashes are only drawn where they depart from the
leg — along the stretch where the two agree, there is nothing to say.

**Moving the market.** A click moves the market to the shock under it. A ladder
is always read from where the market is now, so every leg is re-based —
`PnL(s)` becomes `PnL(s + m) − PnL(m)` — the three readings at the marker fall
into the new origin, and each leg's new delta is whatever its slope used to be
out there, which is the whole reason gamma matters. The old ladder lingers as
a dashed ghost and the old origin is marked `PRIOR`; the market then drifts
back over a few seconds and the ladder with it.

The axis carries ticks every 25bp and the plot has soft edges rather than a
frame. Nothing on it is a level: the vertical is change in PnL, named and left
without a scale, and the only numbers are the shock at the marker and the
market's move.

One bit of geometry is load-bearing: the wing extremes are where the convexity
actually shows, so the box is sized to keep them on screen rather than letting
them run off the canvas and leaving only the flat middle in view.

Three polynomials over seventy-odd samples plus a handful of `tanh` calls is a
few thousand flops a frame, so unlike the frontier's scatter there is nothing
here worth caching.

## The building-section background

Behind "Analytical systems for the daily workflow": the pipeline those tools
run in, drawn as a Sankey — with the validation nodes drawn as the matrices of
checks they are. Fake data, but a real pipeline shape: four sources (holdings,
benchmarks, prices, corporate actions) → two validation matrices → reconcile,
rebalance, analytics, and an exceptions queue → dashboard, advisor email, the
trade file, and review. Ribbon widths are volumes; the volumes drift on slow
sines and the exceptions carry the fail rate, so the diagram breathes and the
thin ribbons to the queue widen when validation is having a bad day. On first
view the diagram fills from the sources rightward, and the first batch waits
for the visitor.

The workflow is the animation:

- **The current.** A pipeline is never actually idle, so every ribbon carries
  a standing current all the time: a few lanes of dashes, more in a wider
  ribbon, each running downstream at its own steady speed.
- **Batches.** Every 2.2 seconds a batch enters and is carried through on that
  current as a stream of packets — a fixed set per link, each riding at its own
  distance behind the front and its own place across the ribbon, each with a
  short tail, so a batch strings out the way a stream does. Nodes flare as a
  batch lands on them.
- **The scan.** When a batch reaches a validation matrix the checks run cell by
  cell behind a scan line, row by row over 0.6 seconds: each cell pulses as it
  passes and settles to checked; the few that fail are drawn hollow and stay
  flagged until the next scan. Then the batch splits — the passes on, the
  failures thin to the queue.
- **Overlap.** A batch takes 3.3 seconds end to end and the next enters after
  2.2, so there are always two in flight at different stages, which is what a
  pipeline looks like from the outside.

**The exceptions path is the one place the diagram leaves the page's blue.**
Failed checks, the ribbons that carry them, the queue they land in and the
review it drains to are drawn in the loss colour, so the part of the system
that exists to be looked at is the part the eye goes to. The flags are still
hollow where the passes are solid, so it does not rest on colour alone.

**Names, when asked for.** At rest, on a wide screen, the only words are the
four stage headings over the columns (sources, checks, process, outputs) and
the caption under the box, which carries the one number worth reading: the
share of what was checked that is going to exceptions at this moment. A band
has room for the title and the hint and nothing else. Pointing at the diagram
names the nodes. Those
names are **generic on purpose** — `SOURCE A`–`D`, `VALIDATE`, `RECONCILE`,
`AUTOMATE`, `ANALYTICS`, `EXCEPTIONS`, `REPORTING`, `DECISIONS`, `WORKFLOWS`,
`REVIEW` — the vocabulary of the section's own copy and nothing more specific
than it. What each node stands for stays where it always was: a comment
beside it in `pipeline.js`. Change a display name there and the chart
follows; change it with the copy, not ahead of it.

**Reading it, and loading it.** Pointing at a node or a ribbon lights its
lineage — everything upstream that feeds it and everything downstream that
depends on it — dims the rest, and puts up its share of the flow. Names are
placed greedily in order of claim, lit lineage first, so on a narrow band two
that want the same ground do not overprint: the later one moves off the middle
of its own bar, or is left out. A click sends a batch. A click on a validation
matrix sends it **bad data** instead: its fail rate jumps by thirty points,
the matrix fills with flags, and the exceptions ribbon swells with what the
checks caught — at the expense of everything downstream, because the volumes
are conserved — until it has washed through a few seconds later.

Bounded like the tree and the network — the outputs are its right edge — so
the box stays inside the canvas and ends above the cards. Cost: seventeen
ribbons — a gradient fill, an outline and up to four dashed lanes each — a
dozen bars, two grids of a few dozen cells, and the packets in two passes, the
batch and what it is losing to exceptions, a path of tails and a path of heads
each: a few hundred canvas operations at most. Hit-testing a ribbon is a
bisection on its easing curve, and only runs while the pointer is on the
chart.

## The volatility surface (parked)

**Not on the page at the moment.** Its canvas and script are commented out in
`index.html` — kept, not deleted, against a project that earns it — and the
neural network below has its place in the toolkit section. Bringing it back is
uncommenting both lines and moving the network to an inner chart (see the
harness notes), since a section carries one chart.

A live implied volatility surface — the pricing dictionary. Every option is
looked up against it, so its shape carries the two things the market is actually
quoting: a skew across strike and a term structure across expiry.

Built with **SSVI**, the surface form of Gatheral's stochastic-volatility-
inspired parameterisation, rather than an arbitrary curved mesh — it is what a
surface is genuinely fitted with, and it stays roughly arbitrage-sane by
construction:

```
w(k, θ) = θ/2 · ( 1 + ρ·φ·k + sqrt((φ·k + ρ)² + 1 − ρ²) )
φ(θ)    = η / θ^γ
σ(k, T) = sqrt( w / T )
```

At `k = 0` the bracket collapses to 2 and `w = θ` exactly, so the ATM line of the
surface *is* the term structure by construction rather than by accident.

| parameter | what it does |
| --- | --- |
| `θ(T)` | ATM term structure — contango when calm, inverted when the front end gets bid |
| `ρ` | the skew; negative for equity, steepens under stress, and the reason the surface leans rather than sitting symmetric |
| `η`, `γ` | how fast the skew flattens with expiry; `γ ≈ 0.44` reproduces the usual `1/√T` decay |

A stress dial drifts between those regimes. Maturities are spaced
**geometrically**, because the curvature lives at the short end and a linear grid
spends its resolution at the back where the surface is flat.

**The strike range is the whole picture.** A real surface is quoted across
moneyness of roughly 0.5 to 3 — log-moneyness of about −1.1 to +0.5 — and that
width is where the skew ridge lives. Plot a narrow ±20% band instead and SSVI is
very nearly linear across it: the result is a tilted plane, which is what a
surface emphatically is not. The wing is the point.

Two pieces of projection geometry are load-bearing, and both were got wrong
first time:

- **The tall corner belongs at the back.** The put wing at the short end is the
  high one, so it is mapped to the far corner and rises into empty space above
  the sheet. Put it near the viewer and a wireframe of a surface this tall folds
  through itself into a tangle.
- **Proportions are a balance, not a maximisation.** Too little vertical and it
  reads as a tilted plane; too little footprint and the mesh self-intersects,
  because a tall surface in axonometric needs depth separation to stay legible.
- **Do not spend the whole clear band on width.** A surface stretched to fill
  the space reads as flat however curved it is — the eye takes a wide, shallow
  footprint as a plane seen edge-on. The box takes a little over half the band
  and its height comes from the vertical room above the toolkit grid rather than
  from its own width, so narrowing it does not flatten it as well. The unspent
  width also carries the chart back toward the middle of the page. The footprint
  depth is tied to the footprint *width*, not the box, so the base stays a proper
  isometric diamond at any box shape and only the vertical axis takes the extra.

**SSVI alone is not enough to look real.** It is monotone in strike, so a fitted
base gives one tall wing and leaves the rest of the sheet very nearly a plane.
Real surfaces are not that clean: event vol at a particular expiry,
structured-product flow parked at a particular strike, and the rest of the
supply-and-demand mess show up as localised humps and dips riding on the fit —
and they move. Four Gaussians in (strike, log-expiry) approximate that, with
centres and amplitudes drifting and the amplitude crossing zero so they surface
and subside rather than sliding about. They are a demo device, not a fit, and the
clamp on the sum is there so a rare coincidence of all four cannot spike the
sheet and squash everything else through the range normalisation.

Two parameter choices are held off their extremes deliberately. Drive `ρ` hard
negative and the call wing goes dead flat, which is most of the sheet; keeping it
moderate and lifting `η` instead makes every slice a skewed smile with *both*
wings rising, which is relief across the whole surface rather than one tall
corner and a plane behind it.

The animation is the surface itself — the base parameters and the bumps drifting
on incommensurate sines, so the skew leans and relaxes, the ridge builds and
decays, and the humps roll across. Nothing sweeps over it; the shape is the
motion. Note that the vertical range auto-scales, so a change in the *level* of
vol is invisible by construction — only changes in *shape* read, which is why
the shape parameters carry the animation.

**One hump, and it stays where it is.** This is the difference between a surface
and a flag. Letting a centre drift makes the relief *travel* across the sheet, so
every part of it is always moving and the whole thing rolls and waves. Pinned and
pulsed instead, the hump swells and subsides over its own patch while the rest of
the sheet holds still — which is how a surface actually behaves: a name gets bid
for a fortnight around one expiry and the rest of the book does not move with it.

Three details keep it reading as vol rather than as an artefact:

- **Wide.** A narrow Gaussian on a smooth sheet is a spike poking through a
  tarpaulin. Spread over most of the strike axis it becomes a swell the surface
  carries, which is both more elegant and closer to what a bid for a region of
  the book actually does to the quotes.
- **A raised cosine with a floor under it**, not a plain sine. The hump breathes
  between a third of its height and full, rather than swinging through zero into
  a pit and back — so it is always present and the surface never flattens off to
  bare SSVI at the bottom of a cycle. A full breath takes about six seconds;
  slower than that and nobody waits long enough to notice the surface is alive.
- **A display curve on the vertical** (`z^0.65`). A real surface has a huge
  dynamic range — the short-dated wing can be five times the long-dated ATM — and
  mapping that linearly spends the whole axis on one corner and presses the rest
  flat against the floor. The exponent lifts the body of the sheet without
  flattening the wall.

Three axes are drawn off the near-left corner — implied vol rising, strike and
expiry running away along the base. That corner is the call wing at the short
end, which is the *low* corner of the surface, so the axes sit in clear space
instead of being buried under the skew wall. Same stroke as the floor so the
frame reads as one object; no ticks and no labels, because the shape is the
point and the numbers are not.

Because the centre is fixed, the Gaussian shape factors are **constants** —
computed once at seed and never again. The hump costs one cosine a frame rather
than `NT + NK` exponentials, so pinning it turned out to be cheaper as well as
better-looking.

Drawn as a wireframe in axonometric projection rather than a filled mesh: it
matches the line language of the other three backgrounds, costs ~30 strokes
instead of a few hundred fills, and depth reads fine from grading the lines by
distance with the boundary picked out. ~360 grid points and one `pow` per expiry
— a few thousand flops a frame, nothing worth caching.

## The research-section background

The classifier that won the thesis, alive behind "Market structure, and what
actually predicts": a fine tree. Of the bank of classifiers run over the
correlation-network features, the one that reached 91.7% was a CART decision
tree allowed up to a hundred splits — which grows deep and lopsided, pure
branches stopping early and mixed ones splitting on until they run out of
samples. That is what is drawn: not a diagram of a tree but a tree grown the way
CART grows one, on fake data shaped like the real features.

**The growth is CART's.** Every split takes a feature from the thesis's own set
— Kruskal stress, density, maximum and mean degree, in-component degree, and
the moments of S&P 500 returns — and a threshold in its range, sends a share of
the node's observations left, and pushes the two children's bull fractions apart
while preserving their weighted mean, which is what a real split does to class
purity. Growth is best-first: the largest, most mixed node splits next, so the
tree is unbalanced the way a fitted one is. A branch stops when it is pure, when
it is down to the minimum leaf size, or at depth seven — the "certain degree" a
fine tree is held to — and the whole tree stops at a leaf budget that follows
the width on show.

Three things move:

- **It grows**, root first, each split branching out of its parent a beat after
  the level above, so entering the section you watch it branch and branch. The
  tree keeps its own clock, and that clock only starts once the chart has
  actually been seen, so the growth is not spent below the fold.
- **Observations arrive** at the root about once a second and are routed
  down — left or right at each split, in proportion to the split — each with a
  short comet tail, lighting the path as they go, to a leaf that flashes the
  regime it predicts. That is the whole of what a decision tree does at
  prediction time, and it is what makes the picture read as a classifier
  rather than a dendrogram.
- **The window rolls.** Every eleven to seventeen seconds a subtree is pruned
  back to its parent, the branches withdrawing deepest-first, and regrown from
  the same node as a different fit. The layout eases to the new leaf count
  rather than snapping, so the rest of the tree makes room the way branches do.

**Purity is the picture.** Every node knows what share of the observations
reaching it were bull regimes, and every branch is tinted by it. The trunk is
the page's own blue, because at the root the classes are still mixed; each
split pushes its two children toward one class or the other, so the colour
separates on the way down exactly as fast as the tree does — toward the bull
colour on one side and the bear colour on the other. Edges are still graded by
depth and weighted by sample count, so the trunk carries the tree and the fine
structure fades toward the leaves. Bull leaves are filled dots and bear leaves
are rings, as before: the two classes are told apart by form as well as by
colour (see *Colour*). A leaf that has just made a call is named for a moment
— `BULL` or `BEAR` — and the same two words mark the two sides of the strip
underneath.

**The skyline.** Under the leaves a strip keeps the count: one bar a leaf, as
tall as the leaf's support on a log scale — linear, one big leaf flattens the
rest — bull above the line and bear below it. A leaf that is pure stands on
one side only; a leaf the tree gave up on stands on both. It is the class
table of the fit, laid out along the bottom of the thing that produced it.

**In the hand.** Pointing at the tree picks the nearest node, lights the path
from the root that leads to it, and gives its rule in a plate pinned to the
corner of the box — `KRUSKAL STRESS ≤ 0.39`, how many observations reach it and
how they split, or, for a leaf, what it calls. The plate is pinned rather than
hung beside the node because beside the node is exactly where the path it is
explaining runs. Clicking a split rolls the window for that branch alone: it
is withdrawn and refitted on the spot. A click anywhere else sends a burst of
a dozen observations down from the root. The thresholds on the plates are
plausible numbers in each feature's range, there to make the rule readable;
the tree is grown on synthetic data and reproduces neither the fitted thesis
model nor its results.

Unlike the frontier and the surface, a tree is a bounded object — its leaves
are its edge — so the box stays inside the canvas rather than bleeding off it.
The section runs long past the paper card, and the card is opaque, so the tree
has a shallow band and must be gone before the card starts. The stops are
lengths rather than percentages (`--viz-fade-a: 26.75rem; --viz-fade-b: 31rem`)
and the canvas has a bounded height, because the section grows when its
disclosures open and a percentage would move with it: the first stop clears
the skyline, the second is still above the card.

A hundred-odd nodes: one cubic per edge — two strokes for the thick ones, a
soft one under the crisp one — one dot per node and a pair of bars per leaf, a
few thousand flops a frame. Nothing worth caching.

## The toolkit-section background

Beside "What I reach for.", in the place the volatility surface held: a neural
network, training. A small multilayer perceptron — seven features in,
three hidden layers of 10, 8 and 5, two regimes out — and it is genuinely
trained, on fake data shaped like the regime problem: online gradient descent,
one sample at a time, cross-entropy on a softmax. Nothing about it is a
recording.

What is drawn is the two passes that make up one step:

- **Forward.** A sample's activations travel left to right along the weights.
  Every connection carries a pulse as bright as the signal on it — the product
  of the activation and the weight, graded against the strongest signal of that
  layer — so the pass reads as a wave over the strong paths rather than a flash
  of everything. Each layer's units fill with their activation as the wave
  reaches them, and the output layer calls the regime.
- **Backward.** The error travels right to left the same way, each pulse as
  bright as the error on its connection — the unit's error times the weight;
  units flare as the error lands on them. Then the weights move. The resting web is drawn by sign and strength —
  two tones, four weights of line — so the change is visible: connections
  thicken, thin and change sign as the network learns.
- **The regime shifts.** Every 40–70 samples the data-generating direction
  changes. What the network knew stops being true, the loss jumps, and it
  learns again — so it never settles into a finished picture.

**The two passes are two colours.** Forward is the page's own light. Backward
is the loss colour, and only as bright as the error it is carrying: when the
call was right and confident there is almost nothing to send back and the
backward pass is a whisper, and when it was wrong the whole network lights up
from the output end. So how well it is doing can be read off the picture
without reading a number.

The number is there too. The two outputs are named for what they are — `BULL`
and `BEAR` — each with its probability as a bar under the name, and the call
is marked against the sample's true regime as it is made: a tick, or a cross
in the loss colour. In the corner a
**loss trace** runs as a ticker: cross-entropy of the network as it stands
against two dozen fresh samples, one point per training step, falling while it
learns and standing straight up — with a marker in the loss colour — wherever
the regime moved. That evaluation uses samples the network is not trained on,
so the trace answers the moment the regime changes rather than a few steps
later.

**In the hand.** Pointing at a unit shows its wiring: every weight into it
and every weight out of it, drawn at its own strength, solid where it excites
and dashed where it inhibits, with the rest of the web stepped back. A plate
in the right-hand column names it: an input by the thesis feature it stands
for and the value on show, a hidden unit by its layer, its number and its
activation, an output by its regime and the probability it has been given. A click **shifts the regime now**: the inputs flare, the trace
spikes, and the network starts over on a problem it has not seen. On a touch
screen, where a finger cannot hover, a tap on a unit reads it and a tap
anywhere else is the click.

Four quiet steps are taken for every animated one, so the loss moves at a
watchable speed rather than a real one, and training waits for the visitor:
the first thing they see the network do is not know the answer.

It is the section's chart in the ordinary way — first child of the section,
placed against the section's first head. It began life as an **inner chart**
beside the education head (see the harness notes below), and that form still
works if the surface ever comes back and the two have to share the section.

Cost: 200 weights and 25 biases. A forward and backward pass is a few hundred
multiplies, and the loss on show is two dozen forward passes per step; the
resting web is eight strokes a frame, a pass in flight adds six paths, and
each unit is a ring and a stamp or two of the glow sprite.

## Canvas backgrounds

`assets/js/viz-core.js` is the harness every canvas on the page runs on. A
visualisation only ever has to answer "draw one frame, at this size, in this
palette, at time t"; everything around that is identical every time, so it lives
in one place: device-pixel-ratio sizing, reading theme tokens out of CSS and
re-reading them on the theme toggle, running rAF only while the canvas is on
screen and the tab is visible, honouring `prefers-reduced-motion` (and data
saver, which gets the same single settled frame), a debounced watch on the
canvas's own size, a
real-elapsed-time clock so a 120Hz display does not run the animation at double
speed, a ~30fps paint cap on coarse-pointer devices — phones and tablets —
which on that clock halves the battery cost without changing the speed, and
following the visitor's pointer.

```js
FZViz.mount("frontier", {
  seed:   function (env) { /* first mount and every resize */ },
  frame:  function (env) { /* draw exactly one frame */ },
  press:  function (env, x, y) { /* optional: a click or a tap on the chart */ },
  settle: function (env) { /* optional: the web font has landed; re-place */ }
});
```

`env` carries `ctx`, `canvas`, `host` (the section), `W`, `H`, `dpr`, `t` and
`dt` in seconds, `frame`, `reduced`, `coarse`, `light` (which way round the
theme is, since a dark accent on a light ground needs more alpha to read the
same), `mode` (`"backdrop"` or `"band"` — see below), `keepOut` (the copy's
box, below), `intro`, `pointer`, `hot` and `cold` (all below), a `palette` of
`"r,g,b"` triplets keyed by token name, an `rgba(token, alpha)` helper, and a
`state` object the spec owns. The canvas is cleared before every frame, so a
spec only ever draws.

Adding another background is: mark the section `.section--viz`, drop one
`<canvas class="section__viz" id="…">` in it, and write one file with
`seed`/`frame` whose box function starts with the one line that handles narrow
screens (below). Nothing in the harness needs to change — the network, the
frontier, the sensitivity spider, the fine tree, the pipeline, the neural
network and the parked vol surface share it unmodified.

**The pointer.** The canvases sit underneath the copy and take no pointer
events of their own, so the harness listens on the section instead and hands
each spec the pointer in canvas coordinates: `env.pointer.x`/`.y` eased,
`.rx`/`.ry` raw, and `.k` — an engagement level that eases from 0 to 1 while
the pointer is over the part of the chart that answers, and back to 0 when it
leaves or has rested for nine seconds (a tap lingers for under three). A spec
says where it answers by setting `env.hot` to a rectangle each frame. The
copy's own box is always excluded, and `env.cold` takes further boxes for copy
the harness did not measure. Everything a spec draws for the pointer is
multiplied by `.k`, so nothing snaps on or off; while the pointer is somewhere
that answers, the section carries `.is-viz-hot`, which the stylesheet turns
into a crosshair. A page that scrolls under a resting mouse is re-read every
frame, so the reading does not go stale.

`spec.press(env, x, y)` is a click or a tap on the part that answers — and
only one that nothing else wanted. A click on a link, a button, a `<summary>`
or a form control is not a press; nor is the end of a drag (anything that
travelled more than 8px was a text selection), nor a click made with a
selection standing. So the copy over a chart works exactly as it did. A finger
cannot hover, so on a touch screen a tap is both the point and the press, and
a chart that needs to tell them apart does so itself: the neural network reads
a tapped unit and shifts the regime on a tap anywhere else.

None of this is reachable from the keyboard, deliberately. The canvases are
`aria-hidden`: they illustrate the copy beside them, what a press changes is a
simulation, and nothing they show is something the page says only there. Under
`prefers-reduced-motion` the pointer is not listened for at all, and each chart
is one settled frame with its caption.

**The intro.** `env.intro` runs from 0 to 1 over 1.9 seconds, starting when
the top of the chart's section is a quarter of the way up the window rather
than when its first pixel shows — started on the first pixel it would be spent
below the fold. Every chart draws itself in on it, and three hold their first
event until it has begun, so the tree's growth, the pipeline's first batch and
the network's first training step happen in front of the visitor. Under reduced
motion it is 1 from the start.

**Light.** `env.add()` and `env.norm()` switch additive compositing on and off
— on the dark theme only, where overlapping strokes brightening each other is
what makes a dense patch read as glowing rather than grey. On the light theme
`add()` changes nothing: adding dark ink to a pale ground does not glow.
`env.glow(tone, x, y, r, alpha)` stamps a soft disc from a 64px sprite cached
per colour. That is a blit; `shadowBlur` is a gaussian per call, which is the
difference between glow being free and glow being the frame budget.

**Captions and plates.** Every chart carries the same three quiet lines in the
page's mono, drawn by `FZViz.hud(env, x, y, title, detail, hint, align, clear,
alpha)`: what it is, beside a dot that breathes while it is live; `SIMULATED`
and whatever state is worth a number; and the one thing the visitor can do
next. `FZViz.hint(env, hover, press)` picks that last line — `HOVER TO …` until
the visitor has pointed at the chart once, `CLICK TO …` after, and `TAP TO …`
from the start on a touch screen. With `clear` the caption erases the chart
under itself the way the copy does, for a chart that cannot promise to stay
out from under it. A still frame gets no hint: it has nothing to offer a
pointer.

`FZViz.tip(env, x, y, lines, k, tone, opt)` is the plate that answers "what is
this I am pointing at": beside the point, flipping sides rather than running
off the canvas, or pinned by its corner (`opt.corner`) on a chart too dense to
lay a plate over.

**A number is never on a canvas without the word `SIMULATED` on it too.** On a
wide screen that is the caption's second line, which is always there. A band's
caption is cut to a single line with no room for it (below), so there `tip`
appends the word to the plate itself — the plate being where the numbers are —
unless the spec passes `opt.plain` because the plate only names something, as
the spider's do. Two charts keep the word in the band caption instead: the
neural network, whose loss is a number on show the whole time, and the hero,
where the caption line has room for it and the plate does not.

Two smaller helpers: `FZViz.fadeBox` dissolves a chart toward the edges of its
own box, for a curve that would otherwise stop dead there, and `FZViz.mix`
blends two palette triplets, which is how the tree tints a branch between the
page's blue and a class colour.

**Keeping a background off the copy.** Washing the chart out with a scrim and
hoping was not good enough — curves still crossed the type and it was tiring to
read. The harness instead measures the section's `.section__head` and hands each
spec the box in `env.keepOut`; the spec calls `FZViz.softErase(ctx, rect, pad,
feather)` at the end of its draw and the chart simply is not there. Exact, no
haze over the type, and it follows the text however it reflows.

Two details make it work. The measurement walks the `offsetParent` chain rather
than using `getBoundingClientRect`, because the section head carries `.reveal`
and holds a `translateY` until it animates in — a rect taken before that would be
off by the transform. And the erase is composed from a solid core plus four edge
and four corner gradients, laid out not to overlap, because `destination-out`
compounds and overlapping fills would cut a visible seam along the edges.

The charts also take their horizontal position *from* that measured box rather
than from a fraction, so the parts worth seeing stay clear of the copy at any
width instead of only at the one they were eyeballed on.

Because the charts can only start where the text stops, the copy's measure is
the one lever that moves them back toward the middle of the page — so a section
carrying a chart shortens it:

```css
.section--viz .section__head:first-of-type { max-width: 64ch; }
```

`:first-of-type` matters: the toolkit section holds three heads, and only the
first one shares its band with the section's chart.

**Inner charts.** A chart for a head that is *not* its section's first cannot be
the section's canvas — the section already has one, with a fade tuned for it.
It is an inner chart instead: the canvas sits in the markup right before its
head, inside `.wrap`, marked `.section__viz--inner`, and names that head through
`spec.keepOut` (`"#neural + .section__head"` — the head right after it). No
chart uses it at the moment; the network did while the surface held the
toolkit section, and the machinery stays for the next time two charts share
a section.

```html
<canvas class="section__viz section__viz--inner" id="neural" aria-hidden="true"></canvas>
<div class="section__head reveal">…</div>
```

The stylesheet does the rest. Absolutely positioned with `top` at `auto`, the
canvas takes its *static position* — exactly where the flow would have put it,
just below the block before it — and runs a fixed depth (30rem) from there,
full bleed via `left: calc(50% - 50vw)`. Inside `.wrap`'s stacking context,
`z-index: -1` puts it behind the copy and above the section fade; so it gets no
fade of its own and must be a bounded chart that ends before whatever follows
its head. The harness measures the keep-out relative to the canvas rather than
its parent (a zero correction for a section's canvas, which starts at the
section's origin), and the head after an inner chart takes the same 64ch
measure a section's first head does. In band mode the same in-flow rule applies
as to any other canvas, which places it between the block before and its head.

A 30rem canvas is also a fraction of the pixels of a section-sized one, which
is worth having on a section as long as the toolkit.

That is better typography on its own (72ch is at the top of the comfortable
range), and it bought the charts about 110px each, which is the difference
between sitting in the right margin and sitting in the page.

One trap that comes with it: `ch` depends on the loaded font, so the text box
moves when the web font swaps in — and the charts are positioned against a
measurement of that box. The harness therefore re-measures on `document.fonts
.ready`, or the keep-out can be left describing the fallback font's layout
rather than the real one.

The same swap moves the section's height, and with it the box of a canvas that
is as tall as its section — which no window event reports. A canvas left at
its old size is stretched to the new box by the browser: about 2% here, enough
to soften its type and to put the pointer a few pixels off whatever it appears
to be on. So the harness watches the canvas's own box (a `ResizeObserver`, with
the window's `resize` kept for where there is none), debounces it, and re-seeds
only when the size, the pixel ratio or the mode has actually changed. A phone
hiding its URL bar fires `resize` and changes none of them, and restarting a
chart mid-scroll for that would be for nothing.

What is left of the scrim is the fade into whatever follows the head, driven by
custom properties so a section can tune it without touching the shared rule:

| property | default | purpose |
| --- | --- | --- |
| `--viz-ink` | `var(--page)` | fade colour; `.section--alt` swaps it to `var(--surface)` |
| `--viz-fade-a` / `--viz-fade-b` | `46%` / `62%` | where the chart starts and finishes dissolving |

About fades late, because its cards are opaque and cover whatever is left.
Experience fades early, because its timeline sits straight on the page and the
chart has to be gone before it starts.

### Band mode — phones and tablets

Below 1024px the copy fills most of the width and there is no clear band beside
it for a chart that must stay off the text. Rather than hide the canvas, the
stylesheet turns it into a **figure**: out of the backdrop position and laid in
flow above the section head at a fixed proportion (`aspect-ratio: 16 / 9`; the
surface and the tree get `4 / 3` because they are drawn tall on purpose), with the fade
switched off because there is nothing under it to dissolve into. The canvas is
already the first child of its section, so no markup moves.

The decision is published to the script rather than duplicated in it:

```css
.section__viz { --viz-mode: backdrop; }
@media (max-width: 1024px) { .section__viz { --viz-mode: band; … } }
```

The harness reads that property off the canvas on every resize and exposes it
as `env.mode`, so the breakpoint lives in the stylesheet and nowhere else, and
rotating a tablet across it flips the mode correctly. In band mode `env.keepOut`
is `null` — a figure sits above the copy, not beside it, and the measurement
would in any case be off by the section's top padding, since an in-flow canvas
no longer shares the section's origin. `softErase` on `null` is a no-op, so a
spec's draw code does not change.

What a spec does with it is one line at the top of its box function:

```js
if (env.mode === "band") return window.FZViz.bandRect(env, 1.5);
```

`bandRect(env, aspect)` is the whole canvas, inset so nothing ends on the canvas
edge, held to the chart's own proportion and centred — a band is wide and short
and most charts are not. The frontier asks for 1.5 (wider and the bullet turns
into a streak), the spider 1.7, the surface 1.0 (its footprint depth is tied to
its width, so a wider box runs the near corner off the bottom), the tree 1.45,
the pipeline 1.6 less a strip along the bottom for its caption, and the neural
network 1.9, since five layers want the width. Everything else in the spec —
the model, the draw, the erase — is untouched, and the desktop path is not
entered at all.

A band has no margin to keep a caption in, so each chart cuts its caption to
the title and the hint — on one line across two corners, or stacked in the one
corner the chart leaves empty — and on the tree and the neural network a
reading takes that corner while there is one. What that costs is the
`SIMULATED` line, which is why a plate on a band carries the word itself (see
*Captions and plates* above).

The hero does the same thing with geometry of its own: `#network` carries the
same `--viz-mode`, and in band mode `network.js` moves the network into the
clear band between the nav and the copy — measured against `.hero__inner`,
since how much room that is depends on the height of the phone, and placed
again through `spec.settle` when the web font lands — while the wide ellipse in
`.hero::after` gives way to a soft edge drawn on the copy's own box
(`.hero__inner::before`), so it follows the text rather than a guess at where
the text is. That soft edge would swallow a caption at the bottom of the band,
so the hero's is one line directly under the nav — the name at the left,
`SIMULATED` and what a tap does at the right — and the cloud starts below it.

On a short phone, or any phone on its side, the band is small and so is the
network, and under 94px there is not room for a line of type and the smallest
cloud both. The type gives way: no caption, and with no caption to say the
figures are simulated, no plate of figures either. The network is then the
backdrop it always was, and a tap still shocks it. Bottom-aligning the hero
copy on narrow screens would buy the band more room, and is the lever to reach
for if that matters.

`network.js` predates the harness and used to carry its own copy of the
lifecycle. It is mounted through `FZViz` like the rest now — sizing, palette,
visibility, pointer, caption and plate all come from the harness — and keeps
one thing of its own: the simulation advances in fixed 1/60 s steps fed from
the harness's real-time `dt`, at most four to a frame, because every rate in
the model is per step. On a wide screen its copy is not one box but four —
eyebrow, name, sub-head and buttons, each narrowed to the width its text
actually sets to — handed to the harness as `env.cold`. The network is knocked
most of the way back under those and nowhere else, so it passes behind the
words as a ghost and comes up to full strength in the gaps between them, and
they are not places to point at the network from.

## Colour

Deep navy with a steel-blue accent — restrained, and legible in both themes.

Every ink, accent and ramp step was contrast-checked against the surface it
actually renders on, in both themes. All text pairs clear WCAG AA (≥ 4.5:1); the
sequential ramp used by the heatmap and confusion matrix switches its label ink
after step 4, where the crossover measured out.

Sequential encoding is one blue hue, low → high. The charts carry a legend, a
readout under the heatmap that names the cell in hand (per-cell hover titles
where script is off), and a `<details>` data table so nothing depends on colour
alone.

**Two semantic accents on the canvases.** `--bull` (green) and `--bear` (coral)
are where the backgrounds leave the single hue, and they always mean the same
thing. `--bear` is loss, error, stress or an exception: the spider's losses and
what delta-gamma gets wrong about them, a short weight on the frontier, the
network's backward pass and its wrong calls, the hero under stress, the
pipeline's failed checks and the queue they go to. `--bull` appears only as its
opposite, in the tree's two classes. Neither is ever the only carrier: bull
leaves are filled and bear leaves are rings, a failed check is hollow where a
passed one is solid, the skyline puts one class above the line and the other
below it, a short weight hangs under the axis, and the network marks a call
with a tick or a cross. Both have their own light-theme values, and their
contrast ratios sit beside them in `style.css` with every other ink's.

The captions and plates on the canvases are deliberately quieter than the
page's text — small mono at partial strength — and are not part of the AA
claim above. They belong to `aria-hidden` illustrations, and the one thing
they say that matters, that the data is simulated, the page's footer says in
full.

## Type

All-sans, in the register of institutional finance rather than editorial design.

- **Libre Franklin** (Franklin Gothic lineage) for headings, the hero masthead and
  stat figures — Light 300 and SemiBold 600 carry the hierarchy.
- **Inter** for body copy, at 16px / 1.65 for long-form legibility.
- **IBM Plex Mono** for the small uppercase labels: eyebrows, tags, chart axes.

Figures are set with `font-variant-numeric: tabular-nums` so columns align.

## Theme

Dark-first. An explicit OS *light* preference flips it; the toggle overrides both
and persists to `localStorage`. Theme is applied by an inline `<head>` script
before first paint, so there is no flash.

The toggle is a wipe where the browser can do one: the new theme opens as a
circle from the button that asked for it (the View Transitions API — `main.js`
sets `--vt-x`, `--vt-y` and `--vt-r` from the button's centre and the farthest
corner, and the stylesheet animates a `clip-path` on the incoming view). The
canvases repaint in the new palette underneath, because `main.js` dispatches
`themechange` and the harness re-reads its tokens, so what the wipe uncovers
has already changed. Without the API, or under reduced motion, the theme simply
changes, as it always did.

## Motion and pointer

Beyond the canvases the page answers the reader in a handful of small ways.
None of them is structural: each is a custom property or a class written by
`main.js` — one measurement a frame on scroll, one a frame on pointer move —
and a rule in the stylesheet that reads it, so with no script, a touch screen
or reduced motion the page is simply the page it was.

- **Where you are.** A hairline along the nav's lower edge fills with the share
  of the page read (`--progress`), once the nav has stuck.
- **The hero arrives in reading order** — eyebrow, name, sub-head, buttons, a
  tenth of a second or so apart. Opacity and a short rise only: the network
  measures that copy by its layout box, which a transform leaves alone.
- **A section's rule is drawn, not switched on**: it runs out from the eyebrow
  as the head is revealed.
- **The timeline fills as it is read.** A brighter line runs down the
  experience timeline to the height of the window it is being read at
  (`--tl`), and each role's marker fills as the line passes it; the current
  role keeps its ring.
- **The glass tiles hold the pointer's light**: a soft pool under it and a
  glint where it is nearest the rim (see *Liquid glass narrative tiles*).
- **The heatmap names what is in hand.** Each cell is the best of a bank of
  classifiers, and which one it was is the part the colour cannot show.
  `research.js` moves that out of the cell's `title` into a line under the
  figure and marks the cell, its row and its column; on a touch screen a tap
  does the same. Nothing is said that the markup did not already say, and with
  no script the titles are still there.
- **The contact section**, the one section with no chart behind it, has a pool
  of light behind its heading that leans toward the pointer (`--gx`, `--gy`,
  registered with `@property` so the move can be eased).
- **Buttons and tags.** The primary button takes a pass of light on hover, the
  hero button's arrow leans the way it points, and a tag brightens under a
  fine pointer.

What is left out is as deliberate. Nothing moves the layout and nothing chases
the pointer around the page. Under `prefers-reduced-motion` nothing animates
and nothing follows the pointer — reveals are simply shown, the theme changes
at a cut, the sheen and the pointer's light are gone — though the hairline and
the timeline still say where the reader is, since those are positions and not
motion. With script off, a `<noscript>` rule in the head shows everything the
reveals would have held back, and print does the same.

## Local preview

Any static server works:

```bash
python -m http.server 8000    # then open http://localhost:8000
npx serve .
```

Opening `index.html` directly also works — nothing here needs a server.

## Editing content

All copy lives in `index.html`, in labelled sections (`<!-- ===== RESEARCH ===== -->`
and so on). The chart values are plain HTML — each heatmap cell carries its own
ramp step in a `style` attribute, and the same numbers repeat in the `<details>`
table beneath it. **If you change a number, change it in both places.**

## Adding new research

The research section is built to grow. Every item other than the featured thesis
is one `<article class="entry">` block inside `<div class="entries">`, and a
copy-paste template sits in an HTML comment directly above that list.

1. Copy an existing `.entry` block and paste it at the top of `<div class="entries">`.
2. Edit the meta line, title, description, link and tags. Delete any line the entry
   does not need — only `.entry__meta` and `.entry__title` are required.
3. Commit and push.

Nothing else needs touching. Section numbers are generated by CSS counters, the
reveal animation attaches to anything carrying `class="reveal"`, and the scroll-spy
reads whatever is in the nav. No CSS changes, no JS changes, no build step.

A piece that earns the full treatment — figures, method steps, a data table — is
built as `<article class="paper">` instead, using the thesis as the model.

### Adding a whole new section

Copy any `<section class="section" id="...">`, give it a fresh `id`, add a matching
`<li><a href="#id">…</a></li>` to the nav, and mark its eyebrow `data-auto`. Every
section number after it renumbers itself.

### Numbering

Section eyebrows (`01 — About`) and card labels (`/ 01`) are **generated**, never
typed. An eyebrow or card label opts in with `data-auto` and leaves its own text
empty; one that carries real text (`Method`, `/ MAY 2022`) simply omits the
attribute and is skipped by the counter.

## Liquid glass narrative tiles

`assets/css/liquid-glass.css` is an optional presentation layer loaded after the
original stylesheet. A tile opts in with `data-glass` and a first child
`<span class="glass-pane" aria-hidden="true"></span>`. Keep the pane decorative;
it never receives pointer input, and the existing links stay interactive.

The layer uses translucent fills, a 6px backdrop blur and a masked 1px rim.
Tune the local `--glass-*` tokens rather than shared theme/chart colors. Tile
padding, text widths, grid gaps and section heights stay unchanged because the
visualizations depend on those dimensions. About and Toolkit retain backing
where the original cards already masked a chart. The featured research paper
opts in only on its narrative header; figures and disclosures keep their
original surfaces. Do not apply glass to a canvas or a figure ancestor.

**The pointer's light.** Under a fine pointer a tile holds a soft pool of
light beneath the cursor, and its rim catches a glint where the cursor is
nearest. `main.js` writes `--mx` / `--my` on the tile — measured against the
pane, since a few panes are inset — and marks it `.is-lit`; the pane fades the
light in and out through `--glass-lit`, a registered property, so it eases
rather than snaps. Tune `--glass-spot` and `--glass-rim`. The transition lives
on the pane and not on the tile, so it cannot override the tile's own reveal.

Dark/light themes, reduced transparency, reduced motion, forced colors and a
no-backdrop-filter fallback are scoped in the same file. The tiles themselves
need no JavaScript, dependencies or network requests; the pointer's light is
the one thing script adds, and without it — or on a touch screen, or under
reduced motion — a tile is exactly as it was.

## Licence

Code under the repository's MIT licence. Written content and CV material © Fan Zhu.
