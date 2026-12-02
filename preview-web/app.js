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
import { AmbientSound, SOUND_DEFS } from "./audio.js";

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
  quality: "ultra", // ultra | balanced | battery
  portrait: false,
  filter: "all",
  query: "",
  weather: null, // {code, temp, wind, isDay, hour, at, live}
  weatherError: false,
};

let stage = null;
const els = {};
let toastTimer = null;
const sound = new AmbientSound();

const QUALITY = {
  ultra: { label: "Ultra 4K", dpr: 2, hint: "Full detail at up to 2× device pixels, 60 fps." },
  balanced: { label: "Balanced", dpr: 1.5, hint: "Sharper than screen resolution, capped at 45 fps." },
  battery: { label: "Battery", dpr: 1, hint: "30 fps, lighter particles and no film grain — for long days." },
};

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
  stage.setScene({
    location,
    mood,
    time,
    batterySaver: state.quality === "battery",
    quality: state.quality,
  });
  updateStageChrome(location, mood, time);
  updateSoundWeather(location, mood, time);
}

/** The ambience follows the same weather the scene is showing. */
function updateSoundWeather(location, mood, time) {
  const windLevel = state.mode === "auto" && state.weather
    ? Math.min(1, state.weather.wind / 45)
    : (MOODS[mood] ? MOODS[mood].wind : 0.3);
  sound.setWeather({
    mood,
    isDay: time !== "night",
    wind: windLevel,
    hasWater: !!(location.scene && location.scene.water && location.scene.water !== "none"),
  });
  const parts = [];
  if (mood === "storm" || mood === "rain") parts.push("rain", "thunder");
  if (windLevel > 0.3) parts.push("wind");
  if (location.scene && location.scene.water && location.scene.water !== "none") parts.push("ocean");
  if (time !== "night" && (mood === "clear" || mood === "partly")) parts.push("birds");
  if (time === "night") parts.push("night");
  if (els.soundWeather) {
    els.soundWeather.textContent = sound.running
      ? `Auto mix · ${parts.join(" · ") || "quiet"}`
      : "Auto mix · waiting for sound to be enabled";
  }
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

  els.resReadout.textContent = `${stage.canvas.width} × ${stage.canvas.height}`;
  if (els.fpsReadout) els.fpsReadout.textContent = `${stage.fps || 0} fps`;
  els.modeReadout.textContent =
    `${state.mode === "auto" ? "Auto live weather" : "Manual wallpaper"} · ${QUALITY[state.quality].label}`;
}

function moodLabel(id) { return (MOODS[id] && MOODS[id].label) || id; }

function dprFor() {
  return Math.min(window.devicePixelRatio || 1, QUALITY[state.quality].dpr);
}

function fitStage() {
  if (!stage) return;
  const rect = els.stage.getBoundingClientRect();
  if (rect.width < 10) return;
  stage.resize(rect.width, rect.height, dprFor());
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

function setQuality(quality) {
  state.quality = quality;
  document.querySelectorAll("[data-quality]").forEach((b) =>
    b.classList.toggle("active", b.dataset.quality === quality)
  );
  if (els.qualityHint) els.qualityHint.textContent = QUALITY[quality].hint;
  fitStage();
  paintStage();
}

/* -------------------------------------------------------------------- sound */

function renderSoundList() {
  els.soundList.innerHTML = "";
  for (const def of SOUND_DEFS) {
    const row = el("div", "sound-row");

    const name = el("div", "sound-name", def.label);
    name.appendChild(el("small", null, def.hint));

    const preview = el("button", "sound-btn", "Preview");
    preview.type = "button";
    preview.setAttribute("aria-label", `Preview ${def.label}`);
    preview.addEventListener("click", async () => {
      try {
        await sound.previewSound(def.id);
        syncSoundMaster();
        toast(`Previewing ${def.label.toLowerCase()} — synthesised live, nothing downloaded.`);
      } catch (err) {
        toast("This browser blocked audio. Tap anywhere, then try again.");
        console.warn("STORM: sound preview failed", err);
      }
    });

    const toggle = el("button", "sound-btn", sound.settings.enabled[def.id] ? "On" : "Off");
    toggle.type = "button";
    toggle.classList.toggle("on", sound.settings.enabled[def.id]);
    toggle.setAttribute("aria-pressed", String(sound.settings.enabled[def.id]));
    toggle.addEventListener("click", async () => {
      const on = !sound.settings.enabled[def.id];
      sound.setEnabled(def.id, on);
      toggle.textContent = on ? "On" : "Off";
      toggle.classList.toggle("on", on);
      toggle.setAttribute("aria-pressed", String(on));
      try {
        await sound.enable();
        syncSoundMaster();
      } catch { /* audio unavailable */ }
      updateSoundWeather(currentLocation(), resolveMood(), resolveTime());
    });

    const range = el("input");
    range.type = "range";
    range.min = "0";
    range.max = "100";
    range.value = String(Math.round((sound.settings.volume[def.id] ?? 0.5) * 100));
    range.setAttribute("aria-label", `${def.label} volume`);
    range.addEventListener("input", () => {
      sound.setVolume(def.id, Number(range.value) / 100);
    });

    row.append(name, preview, toggle, range);
    els.soundList.appendChild(row);
  }
}

function syncSoundMaster() {
  if (!els.soundMaster) return;
  const on = sound.running && !sound.settings.muted;
  els.soundMaster.textContent = !sound.running ? "Enable" : sound.settings.muted ? "Unmute" : "Mute";
  els.soundMaster.setAttribute("aria-pressed", String(on));
  els.soundHint.textContent = !sound.running
    ? "Synthesised on your device — no downloads. Follows the live weather."
    : "On — each sound is synthesised live and follows the weather.";
}

async function toggleSoundMaster() {
  try {
    if (!sound.running) {
      await sound.enable();
    } else {
      sound.setMuted(!sound.settings.muted);
    }
    syncSoundMaster();
    updateSoundWeather(currentLocation(), resolveMood(), resolveTime());
  } catch (err) {
    toast("This browser blocked audio. Tap anywhere, then try again.");
    console.warn("STORM: audio could not start", err);
  }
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
  els.fpsReadout = $("fps-readout");
  els.modeReadout = $("mode-readout");
  els.moodGrid = $("mood-grid");
  els.moodHint = $("mood-hint");
  els.modeHint = $("mode-hint");
  els.qualityHint = $("quality-hint");
  els.portraitToggle = $("portrait-toggle");
  els.soundList = $("sound-list");
  els.soundMaster = $("sound-master");
  els.soundHint = $("sound-hint");
  els.soundWeather = $("sound-weather");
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
    batterySaver: false,
    quality: state.quality,
    onLightning: () => sound.playThunder(1),
  });
  stage.canvas.width = 1280;
  stage.canvas.height = 720;
  fitStage();
  stage.start();
  // Exposed for the app's own verification harness; harmless in production.
  window.__stormStage = stage;
  window.__stormSound = sound;
  window.__stormBuildScene = buildScene;
  window.__stormDrawFrame = drawFrame;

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
  document.querySelectorAll("[data-quality]").forEach((b) =>
    b.addEventListener("click", () => setQuality(b.dataset.quality))
  );
  els.portraitToggle.addEventListener("click", () => setPortrait(!state.portrait));
  els.soundMaster.addEventListener("click", toggleSoundMaster);
  renderSoundList();
  syncSoundMaster();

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
      "This browser cannot install a wallpaper. In the STORM Android app, this button opens Android's own live-wallpaper preview — your wallpaper changes only after you confirm it there."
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
  if (els.qualityHint) els.qualityHint.textContent = QUALITY[state.quality].hint;

  // live frame-rate readout, so quality settings can be judged honestly
  setInterval(() => {
    if (stage && els.fpsReadout) els.fpsReadout.textContent = `${stage.fps || 0} fps`;
  }, 1000);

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
