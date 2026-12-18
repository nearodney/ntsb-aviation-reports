/* Report 03 · Investigation type by highest injury : aircraft damage */
(function () {
  "use strict";
  const { fmt, pct, esc, $, loadJSON, yearRange, segmented, urlState, showError } = window.NTSBUI;
  const CFG = window.NTSB;
  const INJ = CFG.injuryOrder;
  const DMG = CFG.damageOrder;
  const TYPE_LABEL = { ACC: "Accidents", INC: "Incidents", ALL: "Accidents and incidents" };

  const el = {
    heat: $("#sev-heat"),
    label: $("#sev-heat-label"),
    total: $("#sev-total"),
    ranked: $("#sev-ranked"),
    result: $("#sev-result tbody"),
  };

  let cells = [];
  let range;
  let typeSeg;

  function aggregate(types, a, b) {
    const grid = {};
    cells.forEach(([t, inj, dmg, year, n]) => {
      if (!types.includes(t) || year < a || year > b) return;
      const k = inj + ":" + dmg;
      grid[k] = (grid[k] || 0) + n;
    });
    return grid;
  }

  function renderHeat(grid) {
    const values = Object.values(grid);
    const peak = Math.max(1, ...values);
    const total = values.reduce((s, v) => s + v, 0);
    const colTotals = DMG.map((d) => INJ.reduce((s, i) => s + (grid[i + ":" + d] || 0), 0));
    el.heat.tBodies[0].innerHTML = INJ.map((i) => {
      const row = DMG.map((d) => grid[i + ":" + d] || 0);
      const rowTotal = row.reduce((s, v) => s + v, 0);
      return `<tr>
        <th scope="row"><i class="dot dot--${i.toLowerCase()}"></i><span class="mono">${i}</span><small>${esc(CFG.injury[i])}</small></th>
        ${row
          .map((n, j) => {
            const share = n / peak;
            return `<td style="--a:${Math.pow(share, 0.6).toFixed(3)}" class="${share > 0.45 ? "is-dark" : ""}" title="${i}:${DMG[j]} · ${fmt(n)} (${pct(n, total)})">${n ? fmt(n) : "·"}</td>`;
          })
          .join("")}
        <td class="heat__tot">${fmt(rowTotal)}</td>
      </tr>`;
    }).join("");
    el.heat.tFoot.innerHTML = `<tr><th scope="row">Total</th>${colTotals
      .map((t) => `<td class="heat__tot">${fmt(t)}</td>`)
      .join("")}<td class="heat__tot strong">${fmt(total)}</td></tr>`;
    return total;
  }

  function ranked(grid) {
    const total = Object.values(grid).reduce((s, v) => s + v, 0);
    return Object.entries(grid)
      .filter(([, n]) => n > 0)
      .sort((x, y) => y[1] - x[1])
      .map(([combo, n]) => {
        const [inj, dmg] = combo.split(":");
        return { combo, inj, dmg, n, total };
      });
  }

  function renderRanked(list) {
    if (!list.length) {
      el.ranked.innerHTML = `<li class="empty"><strong>No events in this range.</strong><span>Widen the year range to see combinations.</span></li>`;
      return;
    }
    const top = list[0].n;
    el.ranked.innerHTML = list
      .slice(0, 10)
      .map(
        (r) => `<li>
        <span class="ranked__combo mono"><i class="dot dot--${r.inj.toLowerCase()}"></i>${r.combo}</span>
        <span class="ranked__bar"><span style="--w:${((r.n / top) * 100).toFixed(1)}%" class="fill fill--${r.inj.toLowerCase()}"></span></span>
        <span class="ranked__val mono">${fmt(r.n)} <small>${pct(r.n, r.total)}</small></span>
      </li>`
      )
      .join("");
  }

  function renderResult(types, a, b) {
    const rows = [];
    types.forEach((t) => ranked(aggregate([t], a, b)).forEach((r) => rows.push({ t, ...r })));
    el.result.innerHTML = rows.length
      ? rows
          .map(
            (r) => `<tr>
          <td>${esc(CFG.types[r.t])} <span class="mono muted">${r.t}</span></td>
          <td class="mono">${r.combo}</td>
          <td class="muted">${esc(CFG.injury[r.inj])} injury · ${esc(CFG.damage[r.dmg])} damage</td>
          <td class="num strong">${fmt(r.n)}</td>
          <td class="num">${pct(r.n, r.total)}</td>
        </tr>`
          )
          .join("")
      : `<tr><td colspan="5"><div class="empty"><strong>No rows.</strong><span>Nothing was recorded for this selection.</span></div></td></tr>`;
  }

  function render() {
    const type = typeSeg.get();
    const [a, b] = range.get();
    const types = type === "ALL" ? ["ACC", "INC"] : [type];
    const grid = aggregate(types, a, b);
    const total = renderHeat(grid);
    renderRanked(ranked(grid));
    renderResult(types, a, b);
    el.label.textContent = `${TYPE_LABEL[type]} · ${a}–${b}`;
    el.total.textContent = `${fmt(total)} events`;
    urlState.set({ type: type === "ACC" ? "" : type, from: a === range.min ? "" : a, to: b === range.max ? "" : b });
  }

  function init(data) {
    cells = data.cells;
    range = yearRange("sev", render);
    typeSeg = segmented($("#sev-type"), render);
    const t = urlState.get("type");
    if (t === "INC" || t === "ALL") typeSeg.set(t);
    range.set(urlState.get("from") || range.min, urlState.get("to") || range.max);
    render();
  }

  loadJSON(CFG.dataset)
    .then(init)
    .catch((err) => showError(el.ranked, err));
})();
