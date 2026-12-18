/* Shared helpers for the report pages. No framework, no build step. */
(function () {
  "use strict";

  const fmt = (n) => Number(n || 0).toLocaleString("en-US");
  const pct = (a, b, d = 1) => (b ? ((a / b) * 100).toFixed(d) + "%" : "—");
  const esc = (s) =>
    String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  async function loadJSON(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error("Could not load " + url + " (" + res.status + ")");
    return res.json();
  }

  /** Two linked <select>s forming a year range. */
  function yearRange(prefix, onChange) {
    const from = document.getElementById(prefix + "-from");
    const to = document.getElementById(prefix + "-to");
    const min = Number(from.options[0].value);
    const max = Number(from.options[from.options.length - 1].value);
    function get() {
      return [Number(from.value), Number(to.value)];
    }
    function set(a, b) {
      a = Math.max(min, Math.min(max, Number(a) || min));
      b = Math.max(min, Math.min(max, Number(b) || max));
      if (a > b) [a, b] = [b, a];
      from.value = String(a);
      to.value = String(b);
    }
    function changed(e) {
      let [a, b] = get();
      if (a > b) {
        if (e.target === from) to.value = String(a);
        else from.value = String(b);
      }
      onChange(get());
    }
    from.addEventListener("change", changed);
    to.addEventListener("change", changed);
    return { get, set, min, max };
  }

  /** Segmented radio-button group. */
  function segmented(el, onChange) {
    const buttons = $$("button", el);
    function set(v) {
      buttons.forEach((b) => b.setAttribute("aria-checked", String(b.dataset.v === v)));
    }
    function get() {
      const on = buttons.find((b) => b.getAttribute("aria-checked") === "true");
      return on ? on.dataset.v : buttons[0].dataset.v;
    }
    buttons.forEach((b) =>
      b.addEventListener("click", () => {
        set(b.dataset.v);
        onChange(b.dataset.v);
      })
    );
    el.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
      const i = buttons.findIndex((b) => b.dataset.v === get());
      const next = buttons[(i + (e.key === "ArrowRight" ? 1 : buttons.length - 1)) % buttons.length];
      next.focus();
      next.click();
    });
    return { get, set };
  }

  function niceMax(v) {
    if (v <= 5) return 5;
    const p = Math.pow(10, Math.floor(Math.log10(v)));
    for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= v) return m * p;
    return 10 * p;
  }

  /**
   * Per-year bar chart: one primary series with an overlaid secondary series.
   * years: [y0, ..., yN]; primary/secondary: arrays aligned to years.
   */
  function yearChart(el, years, primary, secondary, labels) {
    const W = Math.max(320, el.clientWidth || 800);
    const H = 220;
    const m = { t: 12, r: 8, b: 26, l: 44 };
    const iw = W - m.l - m.r;
    const ih = H - m.t - m.b;
    const top = niceMax(Math.max(1, ...primary));
    const bw = iw / years.length;
    const gap = Math.min(2, bw * 0.25);
    const y = (v) => m.t + ih - (v / top) * ih;
    let svg = `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" aria-hidden="true">`;
    for (let i = 0; i <= 4; i++) {
      const v = (top / 4) * i;
      svg += `<line class="yc__grid" x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}"/>`;
      svg += `<text class="yc__tick" x="${m.l - 6}" y="${y(v) + 4}" text-anchor="end">${fmt(Math.round(v))}</text>`;
    }
    years.forEach((yr, i) => {
      const x = m.l + i * bw + gap / 2;
      const w = Math.max(1, bw - gap);
      const a = primary[i] || 0;
      const f = secondary[i] || 0;
      svg += `<g class="yc__col"><rect class="yc__hit" x="${m.l + i * bw}" y="${m.t}" width="${bw}" height="${ih}"/>`;
      if (a) svg += `<rect class="yc__a" x="${x}" y="${y(a)}" width="${w}" height="${m.t + ih - y(a)}" rx="1"/>`;
      if (f) svg += `<rect class="yc__f" x="${x}" y="${y(f)}" width="${w}" height="${m.t + ih - y(f)}" rx="1"/>`;
      svg += `<title>${yr}: ${fmt(a)} ${labels[0]}, ${fmt(f)} ${labels[1]}</title></g>`;
      if (yr % 5 === 0 || years.length < 12)
        svg += `<text class="yc__tick" x="${m.l + i * bw + bw / 2}" y="${H - 8}" text-anchor="middle">${yr}</text>`;
    });
    svg += `<line class="yc__axis" x1="${m.l}" x2="${W - m.r}" y1="${m.t + ih}" y2="${m.t + ih}"/></svg>`;
    el.innerHTML = svg;
  }

  /** Read/write simple URL query state so filtered views can be shared. */
  const urlState = {
    get(key) {
      return new URLSearchParams(location.search).get(key);
    },
    set(obj) {
      const p = new URLSearchParams(location.search);
      Object.entries(obj).forEach(([k, v]) => (v === "" || v == null ? p.delete(k) : p.set(k, v)));
      const qs = p.toString();
      history.replaceState(null, "", location.pathname + (qs ? "?" + qs : ""));
    },
  };

  function showError(el, err) {
    el.innerHTML = `<div class="empty empty--error"><strong>Report data did not load.</strong><span>${esc(err.message)}</span><button type="button" class="btn" onclick="location.reload()">Try again</button></div>`;
  }

  function debounce(fn, ms) {
    let t;
    return (...args) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...args), ms);
    };
  }

  window.NTSBUI = { fmt, pct, esc, $, $$, loadJSON, yearRange, segmented, yearChart, urlState, showError, debounce };
})();
