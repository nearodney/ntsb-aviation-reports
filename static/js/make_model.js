/* Report 01 · Accident count by acft_make / acft_model */
(function () {
  "use strict";
  const { fmt, pct, esc, $, $$, loadJSON, yearRange, yearChart, urlState, showError, debounce } = window.NTSBUI;

  const PAGE = 50;
  const el = {
    make: $("#mm-make"),
    model: $("#mm-model"),
    search: $("#mm-search"),
    tbody: $("#mm-table tbody"),
    meta: $("#mm-table-meta"),
    more: $("#mm-more"),
    chart: $("#mm-chart"),
    chartLabel: $("#mm-chart-label"),
    kAcc: $("#mm-k-acc"),
    kFat: $("#mm-k-fat"),
    kPct: $("#mm-k-pct"),
    kGrp: $("#mm-k-grp"),
  };

  let rows = [];
  let y0 = 1965;
  let years = [];
  let byMake = new Map();
  let makeNames = [];
  let shown = PAGE;
  let sort = { key: "n", dir: -1 };
  let range;
  let lastFiltered = [];

  function editDistance(a, b) {
    const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      let prev = dp[0];
      dp[0] = i;
      for (let j = 1; j <= b.length; j++) {
        const tmp = dp[j];
        dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
        prev = tmp;
      }
    }
    return dp[b.length];
  }

  function closestMake(q) {
    let best = null;
    let bestD = Infinity;
    for (const name of makeNames.slice(0, 400)) {
      const d = editDistance(q, name.slice(0, Math.max(q.length, Math.min(name.length, q.length + 2))));
      if (d < bestD) {
        bestD = d;
        best = name;
      }
    }
    return bestD <= Math.max(1, Math.floor(q.length / 3)) ? best : null;
  }

  function parseSearch(raw) {
    const q = raw.trim().toUpperCase();
    if (!q) return null;
    const i = q.indexOf(":");
    if (i === -1) return { any: q };
    return { make: q.slice(0, i).trim(), model: q.slice(i + 1).trim() };
  }

  function matches(r, make, model, q) {
    if (make && r.make !== make) return false;
    if (model && r.model !== model) return false;
    if (!q) return true;
    if (q.any) return r.key.includes(q.any);
    if (q.make && !r.make.includes(q.make)) return false;
    if (q.model && !r.model.startsWith(q.model) && !r.model.includes(q.model)) return false;
    return true;
  }

  function inRange(r, a, b) {
    let n = 0;
    let f = 0;
    let first = 0;
    let last = 0;
    const y = r.y;
    for (let i = 0; i < y.length; i += 3) {
      const yr = y0 + y[i];
      if (yr < a || yr > b) continue;
      n += y[i + 1];
      f += y[i + 2];
      if (!first) first = yr;
      last = yr;
    }
    return { n, f, first, last };
  }

  function compute() {
    const [a, b] = range.get();
    const make = el.make.value;
    const model = el.model.value;
    let q = parseSearch(el.search.value);
    let suggestion = null;

    const run = (query) => {
      const out = [];
      const perYearA = new Array(years.length).fill(0);
      const perYearF = new Array(years.length).fill(0);
      for (const r of rows) {
        if (!matches(r, make, model, query)) continue;
        const s = inRange(r, a, b);
        if (!s.n) continue;
        out.push({ r, ...s, p: s.f / s.n });
        const y = r.y;
        for (let i = 0; i < y.length; i += 3) {
          const yr = y0 + y[i];
          if (yr < a || yr > b) continue;
          perYearA[y[i]] += y[i + 1];
          perYearF[y[i]] += y[i + 2];
        }
      }
      return { out, perYearA, perYearF };
    };

    let res = run(q);
    if (!res.out.length && q && (q.make || q.any)) {
      const term = q.make || q.any;
      const near = closestMake(term);
      if (near && near !== term) {
        const alt = q.make !== undefined ? { make: near, model: q.model } : { any: near };
        const altRes = run(alt);
        if (altRes.out.length) {
          suggestion = { from: term, to: near };
          res = altRes;
        }
      }
    }
    return { ...res, a, b, suggestion };
  }

  function sortRows(list) {
    const { key, dir } = sort;
    const val = (x) => (key === "make" ? x.r.make : key === "model" ? x.r.model : x[key]);
    return list.sort((x, y) => {
      const A = val(x);
      const B = val(y);
      if (A < B) return -dir;
      if (A > B) return dir;
      return y.n - x.n;
    });
  }

  function renderTable(list, suggestion) {
    const max = list.reduce((m, x) => Math.max(m, x.n), 1);
    const slice = list.slice(0, shown);
    if (!list.length) {
      el.tbody.innerHTML = `<tr><td colspan="8"><div class="empty"><strong>No accidents match this filter.</strong><span>Try a shorter model prefix (737 instead of 737-200), widen the year range, or reset the filters.</span></div></td></tr>`;
    } else {
      el.tbody.innerHTML = slice
        .map(
          (x, i) => `<tr>
          <td class="num muted">${i + 1}</td>
          <td><button type="button" class="linkish" data-pick-make="${esc(x.r.make)}">${esc(x.r.make)}</button></td>
          <td class="mono"><button type="button" class="linkish" data-pick-make="${esc(x.r.make)}" data-pick-model="${esc(x.r.model)}">${esc(x.r.model)}</button></td>
          <td class="num strong">${fmt(x.n)}</td>
          <td class="num">${fmt(x.f)}</td>
          <td class="num">${pct(x.f, x.n)}</td>
          <td class="num muted">${x.first === x.last ? x.first : x.first + "–" + String(x.last).slice(2)}</td>
          <td class="bar-col"><span class="cellbar" style="--w:${((x.n / max) * 100).toFixed(1)}%"></span></td>
        </tr>`
        )
        .join("");
    }
    let meta = list.length
      ? `Showing ${fmt(Math.min(shown, list.length))} of ${fmt(list.length)} groups`
      : "No groups";
    if (suggestion) meta = `No match for “${esc(suggestion.from)}”, showing ${esc(suggestion.to)} · ` + meta;
    el.meta.innerHTML = meta;
    el.more.hidden = shown >= list.length;
  }

  function render() {
    const { out, perYearA, perYearF, a, b, suggestion } = compute();
    lastFiltered = sortRows(out);
    const n = out.reduce((s, x) => s + x.n, 0);
    const f = out.reduce((s, x) => s + x.f, 0);
    el.kAcc.textContent = fmt(n);
    el.kFat.textContent = fmt(f);
    el.kPct.textContent = pct(f, n);
    el.kGrp.textContent = fmt(out.length);
    renderTable(lastFiltered, suggestion);

    const i0 = a - y0;
    const i1 = b - y0;
    yearChart(el.chart, years.slice(i0, i1 + 1), perYearA.slice(i0, i1 + 1), perYearF.slice(i0, i1 + 1), ["accidents", "fatal"]);
    const make = el.make.value;
    const model = el.model.value;
    const q = el.search.value.trim();
    let label = make ? (model ? `${make}:${model}` : `${make}, all models`) : "all makes and models";
    if (q) label += ` matching “${q}”`;
    el.chartLabel.textContent = `${label} · ${a}–${b}`;

    urlState.set({ make, model, q, from: a === range.min ? "" : a, to: b === range.max ? "" : b });
  }

  function fillModels(make, selected) {
    if (!make) {
      el.model.innerHTML = `<option value="">All models</option>`;
      el.model.disabled = true;
      return;
    }
    const models = (byMake.get(make) || { models: [] }).models;
    el.model.innerHTML =
      `<option value="">All models (${fmt(models.length)})</option>` +
      models.map((r) => `<option value="${esc(r.model)}">${esc(r.model)} · ${fmt(r.n)}</option>`).join("");
    el.model.disabled = false;
    el.model.value = selected && models.some((r) => r.model === selected) ? selected : "";
  }

  function pick(make, model) {
    el.search.value = "";
    if (make && !byMake.has(make)) make = "";
    el.make.value = make || "";
    fillModels(el.make.value, model);
    shown = PAGE;
    render();
  }

  function init(data) {
    y0 = data.first_year;
    years = [];
    for (let y = data.first_year; y <= data.last_year; y++) years.push(y);
    rows = data.rows.map(([make, model, n, f, y]) => ({ make, model, n, f, y, key: make + ":" + model }));

    for (const r of rows) {
      let m = byMake.get(r.make);
      if (!m) byMake.set(r.make, (m = { n: 0, models: [] }));
      m.n += r.n;
      m.models.push(r);
    }
    byMake.forEach((m) => m.models.sort((a, b) => b.n - a.n));
    makeNames = Array.from(byMake.keys()).sort((a, b) => byMake.get(b).n - byMake.get(a).n);

    const alpha = Array.from(byMake.keys()).sort((a, b) => a.localeCompare(b));
    const popular = makeNames.slice(0, 15);
    el.make.innerHTML =
      `<option value="">All makes (${fmt(alpha.length)})</option>` +
      `<optgroup label="Most accidents">${popular.map((m) => `<option value="${esc(m)}">${esc(m)} · ${fmt(byMake.get(m).n)}</option>`).join("")}</optgroup>` +
      `<optgroup label="All makes A–Z">${alpha.map((m) => `<option value="${esc(m)}">${esc(m)} · ${fmt(byMake.get(m).n)}</option>`).join("")}</optgroup>`;
    el.make.disabled = false;

    range = yearRange("mm", () => {
      shown = PAGE;
      render();
    });

    // Restore a shared view from the URL.
    const qMake = urlState.get("make") || "";
    const qModel = urlState.get("model") || "";
    el.search.value = urlState.get("q") || "";
    range.set(urlState.get("from") || range.min, urlState.get("to") || range.max);
    el.make.value = byMake.has(qMake) ? qMake : "";
    fillModels(el.make.value, qModel);

    el.make.addEventListener("change", () => {
      fillModels(el.make.value, "");
      shown = PAGE;
      render();
    });
    el.model.addEventListener("change", () => {
      shown = PAGE;
      render();
    });
    el.search.addEventListener(
      "input",
      debounce(() => {
        shown = PAGE;
        render();
      }, 160)
    );
    $$(".chip").forEach((c) =>
      c.addEventListener("click", () => {
        if (c.hasAttribute("data-reset")) {
          range.set(range.min, range.max);
          pick("", "");
        } else pick(c.dataset.make, c.dataset.model);
      })
    );
    el.tbody.addEventListener("click", (e) => {
      const b = e.target.closest("[data-pick-make]");
      if (b) pick(b.dataset.pickMake, b.dataset.pickModel || "");
    });
    el.more.addEventListener("click", () => {
      shown += PAGE;
      renderTable(lastFiltered, null);
    });
    $$("#mm-table [data-sort]").forEach((b) =>
      b.addEventListener("click", () => {
        const key = b.dataset.sort;
        sort = { key, dir: sort.key === key ? -sort.dir : key === "make" || key === "model" ? 1 : -1 };
        $$("#mm-table [data-sort]").forEach((x) => x.classList.remove("is-asc", "is-desc"));
        b.classList.add(sort.dir === 1 ? "is-asc" : "is-desc");
        shown = PAGE;
        lastFiltered = sortRows(lastFiltered);
        renderTable(lastFiltered, null);
      })
    );
    window.addEventListener("resize", debounce(render, 200));
    render();
  }

  loadJSON(window.NTSB.dataset)
    .then(init)
    .catch((err) => showError(el.chart, err));
})();
