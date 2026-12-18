/* Report 02 · Accident map for KATL, KJFK, KDEN, KLAX, KSEA */
(function () {
  "use strict";
  const { fmt, esc, $, $$, loadJSON, yearRange, segmented, urlState, showError, debounce } = window.NTSBUI;
  const CFG = window.NTSB;

  const AIRPORT_COLORS = { KATL: "#13213a", KJFK: "#e4572e", KDEN: "#2a7f78", KLAX: "#a23b72", KSEA: "#c99a2e" };
  const INJURY_COLORS = { FATL: "#b3261e", SERS: "#e4572e", MINR: "#e9b44c", NONE: "#4f7c6b", UNK: "#8b8f98" };
  const PAGE = 50;

  const el = {
    meta: $("#map-meta"),
    decades: $("#map-decades"),
    tbody: $("#map-table tbody"),
    tmeta: $("#map-table-meta"),
    more: $("#map-more"),
    fatal: $("#map-fatal"),
    checks: $$(".airport input[type=checkbox]"),
  };

  let data;
  let map = null;
  let layer = null;
  let range;
  let typeSeg;
  let shown = PAGE;
  let filtered = [];

  /** Spread records that have no coordinates in a sunflower around the airport. */
  function placeApproximate(points) {
    const groups = new Map();
    points.forEach((p) => {
      p.plat = p.lat;
      p.plon = p.lon;
      if (p.coord !== "airport") return;
      const k = p.lat + "," + p.lon;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(p);
    });
    const golden = Math.PI * (3 - Math.sqrt(5));
    groups.forEach((list) => {
      list.sort((a, b) => (a.date || "").localeCompare(b.date || ""));
      list.forEach((p, i) => {
        const r = 140 * Math.sqrt(i + 1.5); // metres
        const t = i * golden;
        p.plat = p.lat + (r * Math.cos(t)) / 111320;
        p.plon = p.lon + (r * Math.sin(t)) / (111320 * Math.cos((p.lat * Math.PI) / 180));
      });
    });
  }

  function current() {
    const icaos = new Set(el.checks.filter((c) => c.checked).map((c) => c.value));
    const type = typeSeg.get();
    const [a, b] = range.get();
    const fatalOnly = el.fatal.checked;
    return { icaos, type, a, b, fatalOnly };
  }

  function popupHtml(p) {
    const ap = data.airports[p.icao];
    const where =
      p.coord === "event"
        ? "Plotted at the event coordinates"
        : "No usable coordinates on file · placed in the ring around the airport";
    return `<div class="pop">
      <p class="pop__k mono">${esc(p.icao)} · ${esc(p.date || "date unknown")}</p>
      <p class="pop__t">${esc(CFG.types[p.type] || "Unknown type")} · <span style="color:${INJURY_COLORS[p.injury]}">${esc(CFG.injury[p.injury] || p.injury)} injury</span></p>
      <dl>
        <dt>ntsb_no</dt><dd class="mono">${esc(p.ntsb_no || "—")}</dd>
        <dt>Aircraft</dt><dd>${esc(p.aircraft || "—")}</dd>
        <dt>Damage</dt><dd>${esc(CFG.damage[p.damage] || p.damage)}</dd>
        <dt>Fatalities</dt><dd>${fmt(p.fatal)}</dd>
        <dt>Location</dt><dd>${esc(p.city || ap.city)}</dd>
      </dl>
      <p class="pop__n">${where}${p.match === "name" ? " · matched on airport name" : ""}</p>
    </div>`;
  }

  function renderMap() {
    if (!map) return;
    layer.clearLayers();
    // Draw fatal events last so they sit on top.
    const order = { NONE: 0, UNK: 0, MINR: 1, SERS: 2, FATL: 3 };
    filtered
      .slice()
      .sort((a, b) => order[a.injury] - order[b.injury])
      .forEach((p) => {
        const m = L.circleMarker([p.plat, p.plon], {
          radius: p.injury === "FATL" ? 7 : 5.5,
          color: "#fffdf7",
          weight: 1.2,
          fillColor: INJURY_COLORS[p.injury] || INJURY_COLORS.UNK,
          fillOpacity: p.coord === "event" ? 0.92 : 0.72,
          dashArray: p.coord === "event" ? null : "2 2",
        });
        m.bindPopup(() => popupHtml(p), { maxWidth: 280 });
        layer.addLayer(m);
      });
  }

  function renderDecades() {
    const decades = [];
    for (let d = Math.floor(range.min / 10) * 10; d <= range.max; d += 10) decades.push(d);
    const icaos = Object.keys(data.airports);
    const counts = decades.map(() => Object.fromEntries(icaos.map((k) => [k, 0])));
    filtered.forEach((p) => {
      const i = decades.indexOf(Math.floor(p.year / 10) * 10);
      if (i >= 0) counts[i][p.icao]++;
    });
    const max = Math.max(1, ...counts.map((c) => Object.values(c).reduce((s, v) => s + v, 0)));
    el.decades.innerHTML =
      `<div class="decades__bars">` +
      decades
        .map((d, i) => {
          const total = Object.values(counts[i]).reduce((s, v) => s + v, 0);
          const segs = icaos
            .filter((k) => counts[i][k])
            .map(
              (k) =>
                `<span class="decades__seg" style="height:${((counts[i][k] / max) * 100).toFixed(2)}%;background:${AIRPORT_COLORS[k]}" title="${k} · ${d}s: ${counts[i][k]}"></span>`
            )
            .join("");
          return `<div class="decades__col"><span class="decades__total mono">${total || ""}</span><div class="decades__stack">${segs}</div><span class="decades__label mono">${d}s</span></div>`;
        })
        .join("") +
      `</div><p class="legend">${icaos.map((k) => `<span><i class="sw" style="background:${AIRPORT_COLORS[k]}"></i>${k}</span>`).join("")}</p>`;
  }

  function renderTable() {
    if (!filtered.length) {
      el.tbody.innerHTML = `<tr><td colspan="8"><div class="empty"><strong>No events match.</strong><span>Turn an airport back on, switch to all investigation types, or widen the year range.</span></div></td></tr>`;
    } else {
      el.tbody.innerHTML = filtered
        .slice(0, shown)
        .map(
          (p) => `<tr data-id="${esc(p.id)}">
          <td class="mono">${esc(p.date || "—")}</td>
          <td><span class="tagdot" style="background:${AIRPORT_COLORS[p.icao]}"></span><span class="mono">${esc(p.icao)}</span></td>
          <td class="mono">${esc(p.ntsb_no || "—")}</td>
          <td>${esc(CFG.types[p.type] || "—")}</td>
          <td><i class="dot dot--${esc((p.injury || "unk").toLowerCase())}"></i>${esc(CFG.injury[p.injury] || "—")}</td>
          <td>${esc(CFG.damage[p.damage] || "—")}</td>
          <td class="num">${p.fatal ? fmt(p.fatal) : "·"}</td>
          <td class="small">${esc(p.aircraft || "—")}</td>
        </tr>`
        )
        .join("");
    }
    el.tmeta.textContent = filtered.length
      ? `Newest first · showing ${fmt(Math.min(shown, filtered.length))} of ${fmt(filtered.length)}${map ? " · click a row to find it on the map" : ""}`
      : "No events";
    el.more.hidden = shown >= filtered.length;
  }

  function render() {
    const { icaos, type, a, b, fatalOnly } = current();
    const perAirport = Object.fromEntries(Object.keys(data.airports).map((k) => [k, 0]));
    filtered = data.points.filter((p) => {
      if (type !== "ALL" && p.type !== type) return false;
      if (p.year < a || p.year > b) return false;
      if (fatalOnly && p.injury !== "FATL") return false;
      perAirport[p.icao]++;
      return icaos.has(p.icao);
    });
    Object.entries(perAirport).forEach(([k, v]) => {
      const c = document.querySelector(`[data-count="${k}"]`);
      if (c) c.textContent = fmt(v);
    });
    const fatalities = filtered.reduce((s, p) => s + (p.fatal || 0), 0);
    const exact = filtered.filter((p) => p.coord === "event").length;
    el.meta.textContent = `${fmt(filtered.length)} events · ${fmt(fatalities)} fatalities · ${fmt(exact)} with recorded coordinates, ${fmt(filtered.length - exact)} placed around the airport`;
    renderMap();
    renderDecades();
    renderTable();
    urlState.set({
      type: type === "ALL" ? "" : type,
      from: a === range.min ? "" : a,
      to: b === range.max ? "" : b,
      airports: icaos.size === el.checks.length ? "" : Array.from(icaos).join(","),
      fatal: fatalOnly ? "1" : "",
    });
  }

  function airportMarker(ap) {
    const icon = L.divIcon({
      className: "apt-icon",
      html: `<span class="apt-icon__pin" style="--c:${AIRPORT_COLORS[ap.icao]}"></span><span class="apt-icon__label mono">${ap.icao}</span>`,
      iconSize: [16, 16],
      iconAnchor: [8, 8],
    });
    return L.marker([ap.lat, ap.lon], { icon, keyboard: false, zIndexOffset: -500 }).bindTooltip(ap.name, { direction: "top", offset: [0, -8] });
  }

  function initMap() {
    if (typeof L === "undefined") {
      $("#map").innerHTML = `<div class="map__fallback"><p><strong>The map library could not load.</strong> The filters, decade chart and records table below still work.</p></div>`;
      return;
    }
    $("#map").innerHTML = "";
    map = L.map("map", { scrollWheelZoom: false, worldCopyJump: true, zoomSnap: 0.25 });
    L.tileLayer("https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png", {
      maxZoom: 19,
      subdomains: "abcd",
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>',
    }).addTo(map);
    const refs = Object.values(data.airports);
    refs.forEach((ap) => airportMarker(ap).addTo(map));
    const den = data.airports.KDEN;
    if (den && den.historic) {
      L.marker([den.historic.lat, den.historic.lon], {
        icon: L.divIcon({ className: "apt-icon apt-icon--old", html: `<span class="apt-icon__pin" style="--c:${AIRPORT_COLORS.KDEN}"></span>`, iconSize: [12, 12], iconAnchor: [6, 6] }),
        keyboard: false,
        zIndexOffset: -600,
      })
        .bindTooltip(den.historic.name, { direction: "top" })
        .addTo(map);
    }
    layer = L.layerGroup().addTo(map);
    map.fitBounds(L.latLngBounds(refs.map((a) => [a.lat, a.lon])), { padding: [40, 40] });
    map.on("focus", () => map.scrollWheelZoom.enable());
    map.on("blur", () => map.scrollWheelZoom.disable());
  }

  function zoomTo(icao) {
    if (!map) return;
    const pts = filtered.filter((p) => p.icao === icao);
    const ap = data.airports[icao];
    if (pts.length) {
      const b = L.latLngBounds(pts.map((p) => [p.plat, p.plon])).extend([ap.lat, ap.lon]);
      map.flyToBounds(b.pad(0.15), { maxZoom: 13, duration: 0.8 });
    } else map.flyTo([ap.lat, ap.lon], 12, { duration: 0.8 });
    $("#map").scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function init(json) {
    data = json;
    placeApproximate(data.points);
    range = yearRange("map", () => {
      shown = PAGE;
      render();
    });
    typeSeg = segmented($("#map-type"), () => {
      shown = PAGE;
      render();
    });

    // Restore shared state.
    const t = urlState.get("type");
    if (t === "ACC" || t === "INC") typeSeg.set(t);
    range.set(urlState.get("from") || range.min, urlState.get("to") || range.max);
    const aps = urlState.get("airports");
    if (aps) {
      const on = new Set(aps.split(","));
      el.checks.forEach((c) => (c.checked = on.has(c.value)));
    }
    el.fatal.checked = urlState.get("fatal") === "1";

    el.checks.forEach((c) =>
      c.addEventListener("change", () => {
        shown = PAGE;
        render();
      })
    );
    el.fatal.addEventListener("change", () => {
      shown = PAGE;
      render();
    });
    $$("[data-zoom]").forEach((b) => b.addEventListener("click", () => zoomTo(b.dataset.zoom)));
    el.more.addEventListener("click", () => {
      shown += PAGE;
      renderTable();
    });
    el.tbody.addEventListener("click", (e) => {
      const tr = e.target.closest("tr[data-id]");
      if (!tr || !map) return;
      const p = filtered.find((x) => x.id === tr.dataset.id);
      if (!p) return;
      map.flyTo([p.plat, p.plon], 14, { duration: 0.8 });
      layer.eachLayer((m) => {
        const ll = m.getLatLng();
        if (ll.lat === p.plat && ll.lng === p.plon) setTimeout(() => m.openPopup(), 850);
      });
      $("#map").scrollIntoView({ behavior: "smooth", block: "center" });
    });

    initMap();
    render();
    window.addEventListener("resize", debounce(() => map && map.invalidateSize(), 200));
  }

  loadJSON(CFG.dataset)
    .then(init)
    .catch((err) => showError($("#map"), err));
})();
