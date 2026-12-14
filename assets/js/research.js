/* =============================================================================
   Research interactions, one: a compact heatmap view for narrow screens.

   The full matrix remains in the HTML and is the no-JavaScript fallback. On a
   phone, this module reveals a labeled selector and shows one estimation window
   at a time; wider layouts always restore all rows.
   ========================================================================== */

(function () {
  "use strict";

  var select = document.querySelector("[data-heatmap-select]");
  var rows = Array.prototype.slice.call(document.querySelectorAll("[data-heatmap-row]"));
  if (!select || !rows.length || !window.matchMedia) return;

  var control = select.closest(".hm-control");
  var compact = window.matchMedia("(max-width: 720px)");

  function render() {
    var isCompact = compact.matches;
    if (control) control.hidden = !isCompact;
    select.disabled = !isCompact;

    rows.forEach(function (row) {
      row.hidden = isCompact && row.getAttribute("data-heatmap-row") !== select.value;
    });
  }

  select.addEventListener("change", render);
  if (compact.addEventListener) compact.addEventListener("change", render);
  else if (compact.addListener) compact.addListener(render);
  render();
})();

/* =============================================================================
   The heatmap's readout.

   Each cell is the best of a bank of classifiers, and which one it was is the
   part the colour cannot show. The markup carries it in the cell's title; this
   moves it into a line under the figure that answers the pointer — or a tap —
   and marks the row and column the cell belongs to. Nothing is added that the
   HTML did not already say, and with no script the titles are still there.
   ========================================================================== */

(function () {
  "use strict";

  var hm = document.getElementById("accuracy-heatmap");
  if (!hm || !hm.querySelectorAll || !document.createElement) return;

  var cells = Array.prototype.slice.call(hm.querySelectorAll(".hm__cell[title]"));
  if (!cells.length) return;
  var colheads = Array.prototype.slice.call(hm.querySelectorAll(".hm__colhead"));

  var coarse = !!(window.matchMedia && window.matchMedia("(pointer: coarse)").matches);
  var IDLE = (coarse ? "Tap" : "Point at") + " a cell for the classifier behind it.";

  var out = document.createElement("p");
  out.className = "hm__readout";
  out.textContent = IDLE;
  var after = hm.closest ? hm.closest(".figure__scroll") || hm : hm;
  after.parentNode.insertBefore(out, after.nextSibling);

  var on = null, marked = [];

  function clear() {
    for (var i = 0; i < marked.length; i++) marked[i].classList.remove("is-on");
    marked.length = 0;
    on = null;
    out.textContent = IDLE;
  }

  function mark(el) {
    if (!el) return;
    el.classList.add("is-on");
    marked.push(el);
  }

  function show(cell) {
    if (on === cell) return;
    clear();
    on = cell;

    var row = cell.parentNode;
    var inRow = Array.prototype.slice.call(row.querySelectorAll(".hm__cell"));
    mark(cell);
    mark(row.querySelector(".hm__rowhead"));
    mark(colheads[inRow.indexOf(cell)]);

    // "1-month window, 1-week lag — Fine Tree — 91.7%"
    var parts = cell.getAttribute("data-note").split(" — ");
    out.textContent = "";
    if (parts.length === 3) {
      var model = document.createElement("strong");
      model.textContent = parts[1];
      out.appendChild(model);
      out.appendChild(document.createTextNode("  ·  " + parts[0] + "  ·  " + parts[2]));
    } else {
      out.textContent = parts.join("  ·  ");
    }
  }

  cells.forEach(function (cell) {
    // The line under the figure replaces the browser's own slow tooltip.
    cell.setAttribute("data-note", cell.getAttribute("title"));
    cell.removeAttribute("title");

    cell.addEventListener("pointerenter", function (e) {
      if (e.pointerType !== "touch") show(cell);
    });
    cell.addEventListener("pointerleave", function (e) {
      if (e.pointerType !== "touch") clear();
    });
    cell.addEventListener("click", function () {
      if (on === cell && coarse) clear(); else show(cell);
    });
  });
})();
