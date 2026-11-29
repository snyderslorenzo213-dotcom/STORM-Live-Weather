/**
 * STORM Wallpaper Studio — drives the scene engine with real weather data.
 * The Android app ships the same engine natively; this page is the visual
 * proof of every scene, and it uses the same catalogue file the app bundles.
 */
import {
  StormStage,
  MOODS,
  MOOD_ORDER,
  moodFromWeather,
  weatherLabel,
  renderThumbnail,
  buildScene,
  drawFrame,
} from "./scene.js";

const DATA = "./data";
const CACHE_KEY = "storm:weather:";
const CACHE_TTL = 15 * 60 * 1000; // 15 minutes: keeps us inside Open-Meteo's free tier

const state = {
  catalogue: null,
  locations: [],
  byId: new Map(),
  locationId: "cape-town",
  mode: "auto", // auto = live weather, manual = chosen scene
  mood: "clear",
  time: "auto",
  battery: false,
  portrait: false,
  filter: "all",
  query: "",
  weather: null, // {code, temp, wind, isDay, hour, at, live}
  weatherError: false,
};

let stage = null;
const els = {};
let toastTimer = null;

/* ------------------------------------------------------------------ helpers */

function $(id) { return document.getElementById(id); }

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function toast(message) {
  let node = document.querySelector(".toast");
  if (!node) {
    node = el("div", "toast");
    node.setAttribute("role", "status");
    document.body.appendChild(node);
  }
  node.textContent = message;
  requestAnimationFrame(() => node.classList.add("show"));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.classList.remove("show"), 5200);
}

function currentLocation() { return state.byId.get(state.locationId); }

function collectionOf(id) {
  const c = state.catalogue.collections.find((x) => x.id === id);
  return c ? c.name : id;
}

/* ------------------------------------------------------------------ weather */

async function fetchWeather(location) {
  const key = CACHE_KEY + location.id;
  try {
    const cached = JSON.parse(localStorage.getItem(key) || "null");
    if (cached && Date.now() - cached.at < CACHE_TTL) return cached;
  } catch { /* ignore a corrupt cache entry */ }

  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${location.latitude}&longitude=${location.longitude}` +
    `&current=temperature_2m,weather_code,wind_speed_10m,is_day&timezone=auto`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`weather ${res.status}`);
  const json = await res.json();
  const cur = json.current || {};
  const payload = {
    code: Number(cur.weather_code ?? 0),
    temp: Number(cur.temperature_2m ?? 0),
    wind: Number(cur.wind_speed_10m ?? 0),
    isDay: Number(cur.is_day ?? 1) === 1,
    hour: cur.time ? Number(String(cur.time).slice(11, 13)) : new Date().getHours(),
    at: Date.now(),
  };
  try { localStorage.setItem(key, JSON.stringify(payload)); } catch { /* storage full */ }
  return payload;
}

function resolveTime() {
  if (state.time !== "auto") return state.time;
  if (state.mode === "auto" && state.weather) {
    if (!state.weather.isDay) return "night";
    const h = state.weather.hour;
    if (h >= 17 || h <= 6) return "dusk";
    return "day";
  }
  const h = new Date().getHours();
  if (h >= 20 || h < 5) return "night";
  if (h >= 17) return "dusk";
  return "day";
}

function resolveMood() {
  if (state.mode === "auto" && state.weather) {
    return moodFromWeather(state.weather.code, state.weather.wind, state.weather.isDay);
  }
  return state.mood;
}

/* --------------------------------------------------------------- rendering */

function paintStage() {
  if (!stage) return;
  const location = currentLocation();
  const mood = resolveMood();
  const time = resolveTime();
  stage.setScene({ location, mood, time, batterySaver: state.battery });
  updateStageChrome(location, mood, time);
}

function updateStageChrome(location, mood, time) {
  els.placeName.textContent = location.name;
  els.placeSub.textContent = `${location.province} · ${location.blurb}`;
  els.timeChip.textContent = time === "night" ? "Night" : time === "dusk" ? "Dusk" : "Day";

  const live = state.mode === "auto" && state.weather;
  els.liveChip.hidden = !live;
  els.liveChip.innerHTML = `<i></i>${live ? "Live weather" : "Manual"}`;

  if (live) {
    const w = state.weather;
    els.weatherMain.textContent = `${weatherLabel(w.code)} · ${Math.round(w.temp)}°`;
    els.weatherSub.textContent = `Wind ${Math.round(w.wind)} km/h · ${moodLabel(mood)} scene`;
  } else if (state.mode === "auto") {
    els.weatherMain.textContent = "Weather unavailable";
    els.weatherSub.textContent = "Showing the saved scene — no invented conditions";
  } else {
    els.weatherMain.textContent = `${moodLabel(mood)} scene`;
    els.weatherSub.textContent = "Manual selection · live weather paused";
  }

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  els.resReadout.textContent = `${stage.canvas.width} × ${stage.canvas.height}`;
  els.srcReadout.textContent = dpr > 1 ? `Native ${dpr}× device pixels` : "Native scene · no upscaling";
  els.modeReadout.textContent = state.mode === "auto" ? "Auto live weather" : "Manual wallpaper";
}

function moodLabel(id) { return (MOODS[id] && MOODS[id].label) || id; }

function fitStage() {
  if (!stage) return;
  const rect = els.stage.getBoundingClientRect();
  if (rect.width < 10) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  stage.resize(rect.width, rect.height, dpr);
}

/* -------------------------------------------------------------------- cards */

function makeCard(location, mood, time, opts = {}) {
  const card = el("button", "card");
  card.type = "button";
  card.dataset.id = location.id;
  card.setAttribute("aria-pressed", String(location.id === state.locationId));
  if (location.id === state.locationId) card.classList.add("active");

  const canvas = el("canvas");
  card.appendChild(canvas);

  const body = el("div", "card-body");
  body.appendChild(el("div", "card-name", location.name));
  body.appendChild(el("div", "card-meta", `${location.province} · ${collectionOf(location.collection)}`));
  card.appendChild(body);

  if (opts.badge) card.appendChild(el("span", "badge", opts.badge));

  card.addEventListener("click", () => selectLocation(location.id));

  lazyThumb(canvas, location, mood, time);
  return card;
}

const thumbQueue = [];
let thumbRunning = false;

function lazyThumb(canvas, location, mood, time) {
  thumbQueue.push({ canvas, location, mood, time });
  runThumbs();
}

function runThumbs() {
  if (thumbRunning) return;
  thumbRunning = true;
  const step = () => {
    const job = thumbQueue.shift();
    if (!job) { thumbRunning = false; return; }
    const rect = job.canvas.getBoundingClientRect();
    const w = Math.max(180, Math.round(rect.width || 240));
    renderThumbnail(job.canvas, job.location, job.mood, job.time, w, Math.round(w * (9 / 16)), Math.min(window.devicePixelRatio || 1, 2));
    (window.requestIdleCallback || requestAnimationFrame)(step);
  };
  (window.requestIdleCallback || requestAnimationFrame)(step);
}

function thumbMoodFor() {
  return "clear";
}
function thumbTimeFor(location) {
  if (location.collection === "township") return "dusk";
  if (location.collection === "karoo") return "dusk";
  return "day";
}

/* ------------------------------------------------------------------ filters */

function visibleLocations() {
  const q = state.query.trim().toLowerCase();
  return state.locations.filter((l) => {
    if (state.filter !== "all" && l.collection !== state.filter) return false;
    if (!q) return true;
    return `${l.name} ${l.province} ${collectionOf(l.collection)}`.toLowerCase().includes(q);
  });
}

function renderGrid() {
  els.grid.innerHTML = "";
  const list = visibleLocations();
  if (!list.length) {
    els.grid.appendChild(el("p", "hint", "No location matches that search."));
    return;
  }
  for (const location of list) {
    els.grid.appendChild(makeCard(location, thumbMoodFor(location), thumbTimeFor(location)));
  }
}

function renderTabs() {
  els.tabs.innerHTML = "";
  const all = el("button", "tab active", `All locations · ${state.locations.length}`);
  all.type = "button";
  all.dataset.filter = "all";
  els.tabs.appendChild(all);
  for (const c of state.catalogue.collections) {
    const count = state.locations.filter((l) => l.collection === c.id).length;
    const b = el("button", "tab", `${c.name} · ${count}`);
    b.type = "button";
    b.dataset.filter = c.id;
    els.tabs.appendChild(b);
  }
  els.tabs.addEventListener("click", (e) => {
    const btn = e.target.closest(".tab");
    if (!btn) return;
    state.filter = btn.dataset.filter;
    els.tabs.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t === btn));
    renderGrid();
  });
}

function renderMoods() {
  els.moodGrid.innerHTML = "";
  for (const id of MOOD_ORDER) {
    const b = el("button", "mood" + (id === state.mood ? " active" : ""), MOODS[id].label);
    b.type = "button";
    b.dataset.mood = id;
    if (state.mode === "auto") b.disabled = true;
    if (id === state.mood) {
      b.style.borderColor = "rgba(92,200,255,0.6)";
      b.style.color = "#eaf6ff";
    }
    els.moodGrid.appendChild(b);
  }
}

/* ----------------------------------------------------------------- controls */

function selectLocation(id) {
  state.locationId = id;
  const location = currentLocation();
  document.querySelectorAll(".card").forEach((c) => {
    const on = c.dataset.id === id;
    c.classList.toggle("active", on);
    c.setAttribute("aria-pressed", String(on));
  });
  state.weather = null;
  state.weatherError = false;
  paintStage();
  if (state.mode === "auto") loadWeather(location);
}

async function loadWeather(location) {
  try {
    state.weather = await fetchWeather(location);
    state.weatherError = false;
  } catch (err) {
    state.weather = null;
    state.weatherError = true;
    console.warn("STORM: live weather unavailable", err);
  }
  if (currentLocation() === location) paintStage();
}

function setMode(mode) {
  state.mode = mode;
  document.querySelectorAll("[data-mode]").forEach((b) => b.classList.toggle("active", b.dataset.mode === mode));
  els.modeHint.textContent =
    mode === "auto"
      ? "The scene follows the real forecast for this location."
      : "Pick any scene by hand. Live weather is paused.";
  els.moodHint.textContent =
    mode === "auto"
      ? "Locked to live weather. Switch to manual to choose a scene."
      : "Tap a scene to preview it.";
  renderMoods();
  if (mode === "auto") {
    state.weather = null;
    paintStage();
    loadWeather(currentLocation());
  } else {
    paintStage();
  }
}

function setTime(time) {
  state.time = time;
  document.querySelectorAll("[data-time]").forEach((b) => b.classList.toggle("active", b.dataset.time === time));
  paintStage();
}

function setBattery(on) {
  state.battery = on;
  els.batteryToggle.setAttribute("aria-checked", String(on));
  paintStage();
}

function setPortrait(on) {
  state.portrait = on;
  els.portraitToggle.setAttribute("aria-checked", String(on));
  els.stage.classList.toggle("portrait", on);
  requestAnimationFrame(fitStage);
}

/* ------------------------------------------------------------------ licence */

function renderLicence(data) {
  els.licencePolicy.textContent = data.policy;
  els.licenceList.innerHTML = "";
  for (const a of data.assets) {
    const item = el("div", "licence-item");
    item.appendChild(el("h3", null, a.name));
    const dl = el("dl");
    const rows = [
      ["Type", a.type],
      ["Source", a.source],
      ["Creator", a.creator],
      ["Licence", a.licence],
      ["Permitted use", a.permittedUse],
      ["Proof", a.proof],
    ];
    for (const [k, v] of rows) {
      dl.appendChild(el("dt", null, k));
      dl.appendChild(el("dd", null, v));
    }
    item.appendChild(dl);
    els.licenceList.appendChild(item);
  }
  els.licenceNotes.innerHTML = "";
  for (const n of data.notes) els.licenceNotes.appendChild(el("li", null, n));
}

/* --------------------------------------------------------------------- boot */

async function boot() {
  els.stage = $("stage");
  els.placeName = $("place-name");
  els.placeSub = $("place-sub");
  els.timeChip = $("time-chip");
  els.liveChip = $("live-chip");
  els.weatherMain = $("weather-main");
  els.weatherSub = $("weather-sub");
  els.resReadout = $("res-readout");
  els.srcReadout = $("src-readout");
  els.modeReadout = $("mode-readout");
  els.moodGrid = $("mood-grid");
  els.moodHint = $("mood-hint");
  els.modeHint = $("mode-hint");
  els.batteryToggle = $("battery-toggle");
  els.batteryHint = $("battery-hint");
  els.portraitToggle = $("portrait-toggle");
  els.tabs = $("tabs");
  els.grid = $("grid");
  els.licencePolicy = $("licence-policy");
  els.licenceList = $("licence-list");
  els.licenceNotes = $("licence-notes");

  const [catalogue, licences] = await Promise.all([
    fetch(`${DATA}/locations.json`).then((r) => r.json()),
    fetch(`${DATA}/licences.json`).then((r) => r.json()).catch(() => null),
  ]);

  state.catalogue = catalogue;
  state.locations = catalogue.locations;
  state.byId = new Map(state.locations.map((l) => [l.id, l]));

  const hash = new URLSearchParams(location.search).get("place");
  if (hash && state.byId.has(hash)) state.locationId = hash;

  stage = new StormStage($("stage-canvas"), {
    location: currentLocation(),
    mood: state.mood,
    time: "day",
    batterySaver: state.battery,
  });
  stage.canvas.width = 1280;
  stage.canvas.height = 720;
  fitStage();
  stage.start();

  renderTabs();
  renderGrid();
  renderMoods();
  renderLicence(licences || { policy: "", assets: [], notes: [] });

  const townshipGrid = $("township-grid");
  for (const l of state.locations.filter((x) => x.collection === "township")) {
    townshipGrid.appendChild(makeCard(l, "clear", "dusk", { badge: "Township" }));
  }

  const attribution = catalogue.attribution || "";
  $("attribution").textContent = attribution;

  document.querySelectorAll("[data-mode]").forEach((b) =>
    b.addEventListener("click", () => setMode(b.dataset.mode))
  );
  document.querySelectorAll("[data-time]").forEach((b) =>
    b.addEventListener("click", () => setTime(b.dataset.time))
  );
  els.moodGrid.addEventListener("click", (e) => {
    const btn = e.target.closest(".mood");
    if (!btn || state.mode === "auto") return;
    state.mood = btn.dataset.mood;
    renderMoods();
    paintStage();
  });
  els.batteryToggle.addEventListener("click", () => setBattery(!state.battery));
  els.portraitToggle.addEventListener("click", () => setPortrait(!state.portrait));

  $("export-4k").addEventListener("click", () => {
    const location = currentLocation();
    const mood = resolveMood();
    const time = resolveTime();
    toast("Rendering a 3840 × 2160 frame at native resolution…");
    setTimeout(() => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = 3840;
        canvas.height = 2160;
        const scene = buildScene({ location, mood, time, width: 3840, height: 2160, batterySaver: false });
        drawFrame(canvas.getContext("2d"), scene, 1.6);
        canvas.toBlob((blob) => {
          if (!blob) { toast("Could not render that frame."); return; }
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = `storm-${location.id}-${mood}-${time}-4k.png`;
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 5000);
          toast(`Saved ${location.name} at 3840 × 2160 — rendered at that size, never upscaled.`);
        }, "image/png");
      } catch (err) {
        console.warn("STORM: 4K export failed", err);
        toast("This browser could not hold a 4K frame in memory.");
      }
    }, 60);
  });

  $("set-wallpaper").addEventListener("click", () => {
    toast(
      "On Android, STORM opens its own live preview first — then you choose home screen, or home and lock screen. This page is the same engine, running in your browser."
    );
  });

  const search = $("search");
  search.addEventListener("input", () => {
    state.query = search.value;
    renderGrid();
  });

  new ResizeObserver(() => fitStage()).observe(els.stage);
  window.addEventListener("resize", fitStage);

  paintStage();
  loadWeather(currentLocation());

  // keep the scene honest as the day moves on
  setInterval(() => { if (state.mode === "auto") loadWeather(currentLocation()); }, CACHE_TTL);
}

boot().catch((err) => {
  console.error(err);
  const main = document.querySelector("main");
  if (main) {
    const p = el("p", "hint", `Could not load the wallpaper catalogue: ${err.message}`);
    main.prepend(p);
  }
});
