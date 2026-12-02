/**
 * STORM scene engine — South African live wallpaper renderer.
 *
 * One parameter-driven renderer draws every location. Scenes are baked into
 * offscreen layers (sky, terrain, clouds) and animated per frame, so the same
 * geometry that paints a 320px thumbnail paints a 4K UHD frame without any
 * upscaling. This file mirrors app/src/main/java/com/storm/liveweather/render/
 * SceneRenderer.kt; keep the two in step.
 */

export const MOODS = {
  clear: { label: "Clear", cover: 0.08, rain: 0, wind: 0.22, sun: 1.0, dark: 0.0, mist: 0.0 },
  partly: { label: "Partly cloudy", cover: 0.4, rain: 0, wind: 0.38, sun: 0.8, dark: 0.05, mist: 0.05 },
  cloudy: { label: "Cloudy", cover: 0.88, rain: 0, wind: 0.5, sun: 0.14, dark: 0.16, mist: 0.14 },
  rain: { label: "Rain", cover: 0.97, rain: 0.62, wind: 0.55, sun: 0, dark: 0.28, mist: 0.3 },
  storm: { label: "Thunderstorm", cover: 1.0, rain: 1.0, wind: 0.95, sun: 0, dark: 0.44, mist: 0.42 },
  windy: { label: "Windy", cover: 0.5, rain: 0, wind: 1.0, sun: 0.72, dark: 0.05, mist: 0.04 },
  fog: { label: "Fog", cover: 0.72, rain: 0, wind: 0.15, sun: 0.24, dark: 0.1, mist: 1.0 },
};

export const MOOD_ORDER = ["clear", "partly", "cloudy", "rain", "storm", "windy", "fog"];

/** WMO weather code + wind + daylight → scene mood. Never invents weather. */
export function moodFromWeather(code, windKph, isDay) {
  if (!isDay) return code >= 95 ? "storm" : code >= 61 ? "rain" : "clear";
  if (code >= 95) return "storm";
  if (code >= 80 || (code >= 51 && code <= 67)) return "rain";
  if (code === 45 || code === 48) return "fog";
  if (code === 3) return "cloudy";
  if (code === 1 || code === 2) return windKph >= 34 ? "windy" : "partly";
  return windKph >= 34 ? "windy" : "clear";
}

export function weatherLabel(code) {
  if (code >= 95) return "Thunderstorm";
  if (code >= 80) return "Showers";
  if (code >= 61) return "Rain";
  if (code >= 51) return "Drizzle";
  if (code === 45 || code === 48) return "Fog";
  if (code === 3) return "Overcast";
  if (code === 2) return "Partly cloudy";
  if (code === 1) return "Mainly clear";
  return "Clear";
}

/* ------------------------------------------------------------------ colour */

function rgb(hex) {
  const h = hex.replace("#", "");
  const n = parseInt(h.length === 3 ? h.split("").map((c) => c + c).join("") : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export function rgba(color, a) {
  const [r, g, b] = color.startsWith("rgb") ? color.slice(4, -1).split(",").map(Number) : rgb(color);
  return `rgba(${r},${g},${b},${a})`;
}
export function mix(a, b, t) {
  const A = rgb(a), B = rgb(b);
  const c = A.map((v, i) => Math.round(v + (B[i] - v) * t));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}
export function shade(hex, amount) {
  const [r, g, b] = rgb(hex);
  const f = (v) => Math.round(clamp(amount > 0 ? v + (255 - v) * amount : v * (1 + amount), 0, 255));
  return `rgb(${f(r)},${f(g)},${f(b)})`;
}
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/* ------------------------------------------------------------------- noise */

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
}
function makeCanvas(w, h) {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

/** Tileable ±noise: breaks up gradient banding the way film grain does. */
function makeGrain(rand) {
  const size = 256;
  const c = makeCanvas(size, size);
  const g = c.getContext("2d");
  const img = g.createImageData(size, size);
  for (let i = 0; i < img.data.length; i += 4) {
    const a = Math.floor(rand() * 22);
    const light = rand() > 0.5;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = light ? 255 : 0;
    img.data[i + 3] = a;
  }
  g.putImageData(img, 0, 0);
  return c;
}

/* ---------------------------------------------------------------- geometry */

const WATER_KINDS = ["ocean", "lagoon", "canals", "river"];

/** Smooth ridge line from summed sines: cheap, seamless and organic. */
function ridge(rand, baseY, amp, points, sharp) {
  const f = [1.1, 2.3, 4.7, 8.9].map(() => 0.6 + rand() * 1.8);
  const p = [0, 1, 2, 3].map(() => rand() * Math.PI * 2);
  const a = [1, 0.55, 0.28, 0.14];
  const out = [];
  // 4x the sample density: silhouettes curve instead of showing polygon corners.
  const steps = points * 4;
  for (let i = 0; i <= steps; i++) {
    const x = i / steps;
    let v = 0;
    for (let k = 0; k < 4; k++) v += a[k] * Math.sin(x * f[k] * Math.PI * 2 + p[k]);
    v = sharp ? Math.abs(v) : v * 0.6 + 0.4;
    out.push({ x, y: baseY - amp * clamp(v * 0.5 + 0.5, 0, 1) });
  }
  return out;
}

let ridgeHaze = "#9fb6cc";

function fillRidge(ctx, pts, w, bottom, fill) {
  ctx.beginPath();
  ctx.moveTo(-w * 0.02, bottom);
  for (const p of pts) ctx.lineTo(p.x * w, p.y);
  ctx.lineTo(w * 1.02, bottom);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  // Crest catches the sky, base settles into shadow: aerial perspective, not a flat cut-out.
  const top = Math.min(...pts.map((p) => p.y));
  if (bottom - top > 2) {
    ctx.save();
    ctx.clip();
    const g = ctx.createLinearGradient(0, top, 0, bottom);
    g.addColorStop(0, rgba(ridgeHaze, 0.22));
    g.addColorStop(0.55, "rgba(0,0,0,0)");
    g.addColorStop(1, "rgba(5,8,13,0.16)");
    ctx.fillStyle = g;
    ctx.fillRect(0, top, w, bottom - top);
    ctx.restore();
  }
}

function mountainRange(ctx, rand, w, baseY, height, bottom, fill, peaks) {
  const n = peaks || 3;
  const pts = [];
  const step = 120;
  const xs = [];
  for (let i = 0; i < n; i++) xs.push(0.08 + (0.84 * (i + rand() * 0.7)) / n);
  xs.sort((a, b) => a - b);
  for (let i = 0; i <= step; i++) {
    const x = i / step;
    let best = 0;
    for (let k = 0; k < xs.length; k++) {
      const d = Math.abs(x - xs[k]);
      const hk = 1 - d / 0.42;
      if (hk > 0) best = Math.max(best, Math.pow(hk, 1.35));
    }
    const jitter = 0.9 + 0.1 * Math.sin(x * 37.7 + rand() * 6);
    pts.push({ x, y: baseY - height * best * jitter });
  }
  fillRidge(ctx, pts, w, bottom, fill);
  return pts;
}

/* ------------------------------------------------------------------- build */

export function buildScene({ location, mood = "clear", time = "day", width, height, batterySaver = false, quality = "ultra", seedSalt = "" }) {
  const w = Math.max(64, Math.round(width));
  const h = Math.max(64, Math.round(height));
  const q = batterySaver ? "battery" : quality;
  const pal = location.palette;
  const m = MOODS[mood] || MOODS.clear;
  const night = time === "night";
  const dusk = time === "dusk";
  const scene = location.scene || {};
  const water = WATER_KINDS.includes(scene.water);
  const rand = mulberry32(hash(location.id + mood + time + seedSalt));

  const skyStops = night ? pal.skyNight : dusk ? pal.skyDusk : pal.skyDay;
  const horizon = Math.round(h * (water ? 0.585 : 0.645));
  const ground = Math.round(h * 0.735);
  const sunX = night ? 0.74 : dusk ? 0.26 : 0.7;
  const sunY = night ? 0.14 : dusk ? horizon / h - 0.035 : 0.15;

  const geo = { w, h, horizon, ground, sunX, sunY, water, night, dusk, mood, m };

  /* ------------------------------------------------------------ sky layer */
  const sky = makeCanvas(w, h);
  const s = sky.getContext("2d");
  const g = s.createLinearGradient(0, 0, 0, horizon * 1.02);
  g.addColorStop(0, skyStops[0]);
  g.addColorStop(0.55, skyStops[1]);
  g.addColorStop(1, skyStops[2]);
  s.fillStyle = g;
  s.fillRect(0, 0, w, h);

  // atmospheric haze thickening toward the horizon: warm at dusk, clean and bright by day
  const hazeTint = dusk ? mix(skyStops[2], pal.accent, 0.4) : mix(skyStops[2], "#ffffff", 0.34);
  const haze = s.createLinearGradient(0, horizon - h * 0.3, 0, horizon + h * 0.02);
  haze.addColorStop(0, rgba(skyStops[2], 0));
  haze.addColorStop(1, rgba(hazeTint, dusk ? 0.75 : 0.5));
  s.fillStyle = haze;
  s.fillRect(0, horizon - h * 0.3, w, h * 0.32);

  // Sun-side wash: the sky is brighter toward the sun and deeper away from it.
  const side = s.createLinearGradient(0, 0, w, 0);
  side.addColorStop(0, rgba(skyStops[0], 0.12));
  side.addColorStop(clamp(sunX, 0.05, 0.95), rgba(hazeTint, night ? 0.04 : dusk ? 0.28 : 0.16));
  side.addColorStop(1, rgba(skyStops[0], 0.08));
  s.fillStyle = side;
  s.fillRect(0, 0, w, horizon);

  if (night) {
    // stars + a soft galactic band
    const band = s.createLinearGradient(w * 0.1, h * 0.05, w * 0.9, horizon);
    band.addColorStop(0, rgba("#cdd8ff", 0));
    band.addColorStop(0.5, rgba("#cdd8ff", 0.1));
    band.addColorStop(1, rgba("#cdd8ff", 0));
    s.fillStyle = band;
    s.fillRect(0, 0, w, horizon);
    const starCount = batterySaver ? 90 : 190;
    for (let i = 0; i < starCount; i++) {
      const x = rand() * w;
      const y = rand() * horizon * 0.92;
      const r = 0.4 + rand() * 1.5;
      const a = 0.25 + rand() * 0.7 * (1 - y / horizon);
      s.beginPath();
      s.arc(x, y, r, 0, Math.PI * 2);
      s.fillStyle = `rgba(240,246,255,${a.toFixed(3)})`;
      s.fill();
    }
  }

  // sun or moon with glow
  const cx = sunX * w;
  const cy = sunY * h;
  const bodyR = Math.min(w, h) * (night ? 0.038 : 0.028);
  const glowR = Math.min(w, h) * 0.5;
  const sunStrength = m.sun * (night ? 0.85 : 1);
  if (sunStrength > 0.03) {
    const glow = s.createRadialGradient(cx, cy, 0, cx, cy, glowR);
    glow.addColorStop(0, rgba(night ? pal.moon : pal.sun, (night ? 0.45 : 0.5) * sunStrength));
    glow.addColorStop(0.12, rgba(night ? pal.moon : pal.sun, 0.24 * sunStrength));
    glow.addColorStop(0.32, rgba(pal.accent, (dusk || night ? 0.18 : 0.08) * sunStrength));
    glow.addColorStop(1, rgba(pal.accent, 0));
    s.fillStyle = glow;
    s.fillRect(0, 0, w, h);
    // White-hot core inside a softer disc reads as a real sun rather than a flat circle.
    s.beginPath();
    s.arc(cx, cy, bodyR * 1.35, 0, Math.PI * 2);
    s.fillStyle = rgba(night ? pal.moon : pal.sun, 0.28 + 0.5 * sunStrength);
    s.fill();
    s.beginPath();
    s.arc(cx, cy, bodyR * 0.7, 0, Math.PI * 2);
    s.fillStyle = rgba("#ffffff", (night ? 0.5 : 0.85) * sunStrength);
    s.fill();
    if (night) {
      // maria
      s.fillStyle = rgba("#a8b4cf", 0.35);
      for (let i = 0; i < 5; i++) {
        s.beginPath();
        s.arc(cx + (rand() - 0.5) * bodyR, cy + (rand() - 0.5) * bodyR, bodyR * (0.1 + rand() * 0.2), 0, Math.PI * 2);
        s.fill();
      }
    }
  }

  // weather darkening + cold cast
  if (m.dark > 0) {
    s.fillStyle = `rgba(10,16,26,${(m.dark * (night ? 0.35 : 1)).toFixed(3)})`;
    s.fillRect(0, 0, w, h);
  }

  /* -------------------------------------------------------- terrain layer */
  const land = makeCanvas(w, h);
  const t = land.getContext("2d");
  const far = pal.far;
  const mid = pal.mid;
  const near = pal.near;
  ridgeHaze = skyStops[2];

  // far ridge line across the horizon
  const terrainKind = scene.terrain || "hills";
  const ridgeBase = horizon + 2;
  const farFill = mix(far[0], skyStops[2], m.dark > 0.2 ? 0.3 : 0.16);
  if (terrainKind === "mountains") {
    mountainRange(t, rand, w, ridgeBase, h * 0.2, horizon + h * 0.16, farFill, 3);
    mountainRange(t, rand, w, ridgeBase + h * 0.02, h * 0.13, horizon + h * 0.2, mix(far[1], skyStops[2], 0.2), 4);
  } else if (terrainKind === "table") {
    // Table Mountain: broad flat crown with a small notch
    const pts = [];
    for (let i = 0; i <= 120; i++) {
      const x = i / 120;
      let y = ridgeBase - h * 0.02;
      const top = 0.2 + 0.62 * Math.pow(Math.sin(clamp((x - 0.16) / 0.68, 0, 1) * Math.PI), 0.22);
      if (x > 0.2 && x < 0.8) y = ridgeBase - h * 0.19 * (1 - 0.12 * Math.exp(-Math.pow((x - 0.5) / 0.05, 2)));
      else y = ridgeBase - h * 0.19 * top * 0.6;
      pts.push({ x, y });
    }
    fillRidge(t, pts, w, horizon + h * 0.2, farFill);
    // Lion's Head flank
    const lh = [];
    for (let i = 0; i <= 60; i++) {
      const x = i / 60;
      lh.push({ x: 0.8 + x * 0.22, y: ridgeBase - h * 0.1 * Math.sin(x * Math.PI) * 0.9 });
    }
    fillRidge(t, lh, w, horizon + h * 0.2, mix(far[1], skyStops[2], 0.1));
  } else if (terrainKind === "koppies") {
    fillRidge(t, ridge(rand, ridgeBase, h * 0.075, 40, false), w, horizon + h * 0.1, farFill);
    fillRidge(t, ridge(rand, ridgeBase + h * 0.01, h * 0.05, 34, false), w, horizon + h * 0.1, mix(far[1], skyStops[2], 0.1));
  } else if (terrainKind === "dunes") {
    fillRidge(t, ridge(rand, ridgeBase, h * 0.045, 30, false), w, horizon + h * 0.08, farFill);
  } else if (terrainKind === "heads") {
    const left = [];
    for (let i = 0; i <= 40; i++) {
      const x = i / 40;
      left.push({ x: x * 0.34, y: ridgeBase - h * 0.13 * Math.sin(x * Math.PI * 0.92) });
    }
    fillRidge(t, left, w, horizon + h * 0.12, farFill);
    const right = [];
    for (let i = 0; i <= 40; i++) {
      const x = i / 40;
      right.push({ x: 0.68 + x * 0.32, y: ridgeBase - h * 0.11 * Math.sin(x * Math.PI * 0.92) });
    }
    fillRidge(t, right, w, horizon + h * 0.12, farFill);
  } else if (terrainKind === "cliffs") {
    fillRidge(t, ridge(rand, ridgeBase, h * 0.06, 30, false), w, horizon + h * 0.1, farFill);
  } else if (terrainKind === "low") {
    fillRidge(t, ridge(rand, ridgeBase, h * 0.022, 26, false), w, horizon + h * 0.06, farFill);
  } else {
    fillRidge(t, ridge(rand, ridgeBase, h * 0.06, 34, false), w, horizon + h * 0.1, farFill);
  }

  // water
  let waterTop = 0, waterBottom = 0;
  if (water) {
    waterTop = horizon;
    waterBottom = h;
    const wg = t.createLinearGradient(0, waterTop, 0, h);
    wg.addColorStop(0, mix(pal.water[0], skyStops[2], 0.42));
    wg.addColorStop(0.35, pal.water[0]);
    wg.addColorStop(1, pal.water[1]);
    t.fillStyle = wg;
    t.fillRect(0, waterTop, w, waterBottom - waterTop);
    // the sky's own colour reflected in the first stretch of water
    const refl = t.createLinearGradient(0, waterTop, 0, waterTop + (waterBottom - waterTop) * 0.2);
    refl.addColorStop(0, rgba(skyStops[2], 0.42));
    refl.addColorStop(1, rgba(skyStops[2], 0));
    t.fillStyle = refl;
    t.fillRect(0, waterTop, w, (waterBottom - waterTop) * 0.2);
    // bright horizon line
    t.fillStyle = rgba(mix(skyStops[2], pal.sun, 0.35), 0.55);
    t.fillRect(0, waterTop - Math.max(1, h * 0.0015), w, Math.max(1.5, h * 0.003));
    // distant swell bands
    for (let i = 0; i < 14; i++) {
      const y = waterTop + (waterBottom - waterTop) * Math.pow(i / 14, 1.6);
      t.fillStyle = rgba(mix(pal.water[0], "#ffffff", 0.5), 0.05 + 0.05 * rand());
      t.fillRect(0, y, w, Math.max(1, (waterBottom - waterTop) * 0.004 * (1 + i * 0.3)));
    }
  }

  // mid ground (hills / banks / town platform)
  if (!water || scene.water === "river" || scene.water === "canals") {
    const midBase = water ? waterTop + h * 0.06 : ground;
    fillRidge(t, ridge(rand, midBase, h * 0.045, 30, false), w, h, mix(mid[0], skyStops[2], 0.12));
    if (scene.water === "river") {
      // river band carved through the middle ground
      const rg = t.createLinearGradient(0, waterTop, 0, waterTop + h * 0.1);
      rg.addColorStop(0, mix(pal.water[0], skyStops[2], 0.45));
      rg.addColorStop(1, pal.water[1]);
      t.fillStyle = rg;
      t.beginPath();
      t.moveTo(0, waterTop + h * 0.05);
      for (let i = 0; i <= 40; i++) {
        const x = i / 40;
        t.lineTo(x * w, waterTop + h * (0.05 + 0.03 * Math.sin(x * 6 + 1.2)));
      }
      for (let i = 40; i >= 0; i--) {
        const x = i / 40;
        t.lineTo(x * w, waterTop + h * (0.13 + 0.02 * Math.sin(x * 5 + 2.4)));
      }
      t.closePath();
      t.fill();
      waterTop = waterTop + h * 0.02;
      waterBottom = waterTop + h * 0.11;
    }
  }

  // near ground
  if (!water || scene.terrain === "dunes" || scene.terrain === "cliffs") {
    const nearBase = water ? h * 0.94 : ground + h * 0.02;
    fillRidge(t, ridge(rand, nearBase, h * 0.03, 26, false), w, h, mix(near[0], mid[0], 0.3));
    // Fine ground texture: stops the foreground reading as a flat vector fill.
    if (!batterySaver) {
      t.save();
      t.fillStyle = rgba(mix(near[0], "#000000", 0.35), 0.2);
      const dots = Math.round((w * h) / 2000);
      for (let i = 0; i < dots; i++) {
        const x = rand() * w;
        const y = nearBase + rand() * (h - nearBase);
        const r = 0.7 + rand() * 1.4;
        t.fillRect(x, y, r, r);
      }
      t.restore();
    }
  }

  // structures (silhouettes; windows light up at night)
  drawStructures(t, geo, scene, pal, rand, night, batterySaver);

  /* ---------------------------------------------------------- cloud layer */
  // Two parallax decks built at full resolution: a high, soft veil and a lower
  // cumulus deck whose crowns catch the sun while its bases fall into shade.
  const cover = m.cover;
  const cloudsFar = buildCloudLayer({
    w, h, pal, skyStops, m, rand, night, dusk,
    count: Math.round((batterySaver ? 3 : 5) * (0.5 + cover)),
    heightFactor: 0.42, sizeFactor: 0.6, alphaFactor: 0.8, cirrus: true,
  });
  const cloudsNear = cover > 0.14
    ? buildCloudLayer({
        w, h, pal, skyStops, m, rand, night, dusk,
        count: Math.round((batterySaver ? 4 : 8) * (0.4 + cover)),
        heightFactor: 0.54, sizeFactor: 1, alphaFactor: 1, cirrus: false,
      })
    : null;

  /* ---------------------------------------------------------- foreground */
  const fg = buildForeground(scene, pal, rand, w, h, night, batterySaver);

  /* ------------------------------------------------------------ particles */
  const rainCount = Math.round((batterySaver ? 90 : 260) * m.rain);
  const drops = [];
  for (let i = 0; i < rainCount; i++) {
    drops.push({
      x: rand(),
      y: rand(),
      len: 0.02 + rand() * 0.05,
      speed: 0.7 + rand() * 0.8,
      a: 0.12 + rand() * 0.28,
    });
  }
  const spray = [];
  if (m.wind > 0.7 && water) {
    const n = batterySaver ? 20 : 55;
    for (let i = 0; i < n; i++) spray.push({ x: rand(), y: 0.62 + rand() * 0.2, r: 1 + rand() * 2.5, s: 0.2 + rand() * 0.6 });
  }

  // Water stops where a beach or cliff foreground takes over, so live wave
  // lines never paint over sand.
  const waterVisibleBottom = water && (scene.terrain === "dunes" || scene.terrain === "cliffs")
    ? h * 0.94
    : waterBottom;

  // Birds only fly in fair daylight — never invented in a storm or at night.
  const birds = [];
  if (!night && m.rain === 0 && m.cover < 0.6 && !batterySaver) {
    const n = 5 + Math.floor(rand() * 4);
    for (let i = 0; i < n; i++) {
      birds.push({
        x: rand(),
        y: 0.12 + rand() * 0.3,
        size: 0.6 + rand() * 0.9,
        speed: 0.012 + rand() * 0.02,
        phase: rand() * 6.28,
        flap: 2 + rand() * 2,
      });
    }
  }

  // Rain splash points, kept off the sky.
  const splashes = [];
  if (m.rain > 0.05 && !batterySaver) {
    const n = Math.round(26 * m.rain);
    for (let i = 0; i < n; i++) {
      splashes.push({
        x: rand(),
        y: 0.7 + rand() * 0.29,
        phase: rand(),
        speed: 0.5 + rand() * 0.9,
        size: 0.5 + rand() * 1.4,
      });
    }
  }

  const grain = makeGrain(rand);

  return {
    id: `${location.id}:${mood}:${time}`,
    grain,
    location,
    geo,
    pal,
    mood,
    time,
    night,
    dusk,
    batterySaver,
    quality: q,
    layers: { sky, land, cloudsFar, cloudsNear },
    fg,
    drops,
    spray,
    birds,
    splashes,
    sunColumn: { x: sunX, y: sunY, strength: sunStrength },
    waterBand: { top: waterTop, bottom: waterVisibleBottom, active: water },
    cloudSpeedFar: 0.0025 + m.wind * 0.006,
    cloudSpeedNear: 0.005 + m.wind * 0.014,
    mist: m.mist,
    lightning: { next: 2.5 + rand() * 6, flash: 0, bolt: null, seed: rand(), onStrike: null },
  };
}

/**
 * One cloud deck, baked at full width. Puffs are drawn across both edges so the
 * layer tiles seamlessly when two copies drift past each other.
 */
function buildCloudLayer({ w, h, pal, skyStops, m, rand, night, dusk, count, heightFactor, sizeFactor, alphaFactor, cirrus }) {
  const ch = Math.max(32, Math.round(h * heightFactor));
  const canvas = makeCanvas(w, ch);
  const g = canvas.getContext("2d");
  const cover = m.cover;
  const lit = night
    ? mix("#3d4a63", skyStops[2], 0.35)
    : dusk
      ? mix(pal.sun, "#ffffff", 0.5)
      : mix(skyStops[2], "#ffffff", 0.82 - m.dark * 0.5);
  const shaded = night
    ? "#111826"
    : dusk
      ? mix(skyStops[1], "#2a2438", 0.5)
      : mix(skyStops[1], "#202a38", 0.38 + m.dark * 0.45);
  const alpha = (0.12 + cover * 0.3) * alphaFactor;
  const baseScale = (w / 1400) * sizeFactor;

  const puff = (px, py, pr) => {
    for (const dx of [-w, 0, w]) {
      const x = px + dx;
      if (x + pr < 0 || x - pr > w) continue;
      const base = g.createRadialGradient(x, py + pr * 0.22, 0, x, py + pr * 0.22, pr);
      base.addColorStop(0, rgba(shaded, alpha * 0.62));
      base.addColorStop(0.55, rgba(shaded, alpha * 0.34));
      base.addColorStop(1, rgba(shaded, 0));
      g.fillStyle = base;
      g.fillRect(x - pr, py - pr * 0.8, pr * 2, pr * 2);

      const lr = pr * 0.82;
      const ly = py - pr * 0.26;
      const crown = g.createRadialGradient(x, ly, 0, x, ly, lr);
      crown.addColorStop(0, rgba(lit, alpha * 0.92));
      crown.addColorStop(0.5, rgba(lit, alpha * 0.46));
      crown.addColorStop(1, rgba(lit, 0));
      g.fillStyle = crown;
      g.fillRect(x - lr, ly - lr, lr * 2, lr * 2);
    }
  };

  if (cover > 0.05) {
    for (let i = 0; i < count; i++) {
      const bandY = ch * (0.12 + rand() * 0.5);
      const cx = rand() * w;
      const scale = (0.55 + rand() * 1.0) * baseScale;
      const puffs = 7 + Math.floor(rand() * 8);
      for (let p = 0; p < puffs; p++) {
        const px = cx + (p - puffs / 2) * 78 * scale * (0.7 + rand() * 0.6);
        const py = bandY + (rand() - 0.5) * 40 * scale;
        const pr = (52 + rand() * 86) * scale;
        puff(px, py, pr);
      }
    }
  }

  // Thin cirrus streaks on clearer days: high, bright and almost weightless.
  if (cirrus && cover < 0.65 && m.rain === 0) {
    const streaks = 6;
    for (let i = 0; i < streaks; i++) {
      const y = ch * (0.08 + rand() * 0.4);
      const x = rand() * w;
      const len = w * (0.18 + rand() * 0.35);
      const grad = g.createLinearGradient(x, y, x + len, y + ch * 0.02);
      grad.addColorStop(0, rgba(lit, 0));
      grad.addColorStop(0.45, rgba(lit, 0.1 + rand() * 0.1));
      grad.addColorStop(1, rgba(lit, 0));
      g.fillStyle = grad;
      g.fillRect(x, y, len, Math.max(1.5, ch * 0.012));
    }
  }

  // A low, dark storm shelf pressed under the cloud deck.
  if (m.dark > 0.25) {
    const shelf = g.createLinearGradient(0, 0, 0, ch * 0.5);
    shelf.addColorStop(0, rgba("#141b27", 0.4 * m.dark));
    shelf.addColorStop(1, rgba("#141b27", 0));
    g.fillStyle = shelf;
    g.fillRect(0, 0, w, ch * 0.5);
  }
  return canvas;
}

function buildForeground(scene, pal, rand, w, h, night, batterySaver) {
  const fg = { kind: scene.foreground || "grass", items: [] };
  const groundY = h * 0.985;
  if (fg.kind === "palms") {
    const n = w > h ? 3 : 2;
    for (let i = 0; i < n; i++) {
      fg.items.push({
        x: 0.12 + rand() * 0.76,
        height: 0.3 + rand() * 0.16,
        lean: (rand() - 0.5) * 0.5,
        phase: rand() * 6.28,
        fronds: 7 + Math.floor(rand() * 3),
      });
    }
  } else if (fg.kind === "acacia") {
    fg.items.push({ x: 0.16 + rand() * 0.2, height: 0.26 + rand() * 0.08, lean: 0.1, phase: rand() * 6.28 });
    if (w > h * 1.2) fg.items.push({ x: 0.72 + rand() * 0.2, height: 0.18 + rand() * 0.06, lean: -0.08, phase: rand() * 6.28 });
  } else if (fg.kind === "oaks") {
    for (let i = 0; i < 3; i++) fg.items.push({ x: 0.1 + i * 0.32 + rand() * 0.1, r: 0.06 + rand() * 0.05, phase: rand() * 6.28 });
  } else if (fg.kind === "reeds" || fg.kind === "grass" || fg.kind === "fynbos") {
    const n = batterySaver ? 60 : 150;
    for (let i = 0; i < n; i++) {
      fg.items.push({
        x: rand(),
        height: (fg.kind === "reeds" ? 0.06 : 0.028) + rand() * (fg.kind === "reeds" ? 0.08 : 0.05),
        bend: (rand() - 0.5) * 0.4,
        phase: rand() * 6.28,
        width: 0.6 + rand() * 1.4,
      });
    }
  }
  fg.groundY = groundY;
  fg.color = night ? mix(pal.near[1], "#000000", 0.25) : pal.near[0];
  fg.colorLight = night ? mix(pal.near[0], "#000000", 0.1) : mix(pal.near[0], pal.mid[1], 0.4);
  return fg;
}

function drawStructures(ctx, geo, scene, pal, rand, night, batterySaver) {
  const { w, h, horizon, ground, water } = geo;
  const list = scene.structures || [];
  const baseY = water ? horizon + h * 0.012 : ground + h * 0.01;
  const dark = night ? mix(pal.near[0], "#05070c", 0.5) : pal.near[0];
  const lightOn = night ? pal.light : null;

  for (const kind of list) {
    if (kind === "skyline") {
      const n = 16;
      let x = -w * 0.02;
      for (let i = 0; i < n; i++) {
        const bw = w * (0.03 + rand() * 0.055);
        const bh = h * (0.03 + rand() * 0.1);
        ctx.fillStyle = dark;
        ctx.fillRect(x, baseY - bh, bw, bh + h * 0.02);
        if (rand() > 0.7) {
          ctx.fillRect(x + bw * 0.45, baseY - bh - h * 0.02, Math.max(1.2, w * 0.0025), h * 0.02);
        }
        if (lightOn && !batterySaver) {
          const cols = Math.max(1, Math.floor(bw / (w * 0.011)));
          const rows = Math.max(1, Math.floor(bh / (h * 0.016)));
          for (let cx = 0; cx < cols; cx++) {
            for (let cy = 0; cy < rows; cy++) {
              if (rand() > 0.55) {
                ctx.fillStyle = rgba(lightOn, 0.35 + rand() * 0.5);
                ctx.fillRect(x + bw * 0.18 + cx * w * 0.011, baseY - bh + h * 0.008 + cy * h * 0.016, w * 0.005, h * 0.006);
              }
            }
          }
          ctx.fillStyle = dark;
        }
        x += bw * (0.82 + rand() * 0.4);
        if (x > w * 1.02) break;
      }
    } else if (kind === "township") {
      // rows of homes with pitched roofs, a church and street lights
      const rows = 2;
      for (let r = 0; r < rows; r++) {
        const scale = 1 - r * 0.25;
        const rowY = baseY - r * h * 0.045;
        const step = w * (0.055 + rand() * 0.02);
        for (let x = -w * 0.03; x < w * 1.03; x += step) {
          const hw = step * (0.55 + rand() * 0.3);
          const hh = h * (0.028 + rand() * 0.02) * scale;
          ctx.fillStyle = r === 0 ? dark : mix(pal.mid[0], pal.near[0], 0.5);
          ctx.fillRect(x, rowY - hh, hw, hh);
          ctx.beginPath();
          ctx.moveTo(x - hw * 0.06, rowY - hh);
          ctx.lineTo(x + hw * 0.5, rowY - hh - hh * 0.55);
          ctx.lineTo(x + hw * 1.06, rowY - hh);
          ctx.closePath();
          ctx.fill();
          if (lightOn && rand() > 0.45) {
            ctx.fillStyle = rgba(lightOn, 0.4 + rand() * 0.45);
            ctx.fillRect(x + hw * 0.22, rowY - hh * 0.62, hw * 0.18, hh * 0.28);
            ctx.fillRect(x + hw * 0.62, rowY - hh * 0.62, hw * 0.18, hh * 0.28);
          }
        }
      }
      // street lights
      if (lightOn) {
        for (let i = 0; i < 7; i++) {
          const x = w * (0.06 + i * 0.14);
          ctx.fillStyle = rgba(lightOn, 0.5);
          ctx.fillRect(x, baseY - h * 0.07, Math.max(1, w * 0.0018), h * 0.07);
          const glow = ctx.createRadialGradient(x, baseY - h * 0.072, 0, x, baseY - h * 0.072, h * 0.028);
          glow.addColorStop(0, rgba(lightOn, 0.55));
          glow.addColorStop(1, rgba(lightOn, 0));
          ctx.fillStyle = glow;
          ctx.fillRect(x - h * 0.03, baseY - h * 0.1, h * 0.06, h * 0.06);
        }
      }
    } else if (kind === "towers") {
      // Orlando-style cooling towers
      const tw = w * 0.075;
      const th = h * 0.15;
      for (let i = 0; i < 2; i++) {
        const x = w * (0.56 + i * 0.11);
        ctx.fillStyle = dark;
        ctx.beginPath();
        ctx.moveTo(x, baseY);
        ctx.bezierCurveTo(x + tw * 0.32, baseY - th * 0.4, x + tw * 0.14, baseY - th * 0.72, x + tw * 0.28, baseY - th);
        ctx.lineTo(x + tw * 0.72, baseY - th);
        ctx.bezierCurveTo(x + tw * 0.86, baseY - th * 0.72, x + tw * 0.68, baseY - th * 0.4, x + tw, baseY);
        ctx.closePath();
        ctx.fill();
      }
    } else if (kind === "lighthouse") {
      const x = w * 0.2;
      const th = h * 0.16;
      ctx.fillStyle = dark;
      ctx.beginPath();
      ctx.moveTo(x, baseY);
      ctx.lineTo(x + w * 0.008, baseY - th);
      ctx.lineTo(x + w * 0.026, baseY - th);
      ctx.lineTo(x + w * 0.034, baseY);
      ctx.closePath();
      ctx.fill();
      ctx.fillRect(x + w * 0.006, baseY - th - h * 0.012, w * 0.022, h * 0.014);
      const lamp = ctx.createRadialGradient(x + w * 0.017, baseY - th - h * 0.006, 0, x + w * 0.017, baseY - th - h * 0.006, h * 0.05);
      lamp.addColorStop(0, rgba(pal.light, night ? 0.85 : 0.5));
      lamp.addColorStop(1, rgba(pal.light, 0));
      ctx.fillStyle = lamp;
      ctx.fillRect(x - h * 0.05, baseY - th - h * 0.06, h * 0.12, h * 0.1);
    } else if (kind === "boats" || kind === "marina") {
      const n = kind === "marina" ? 7 : 3;
      for (let i = 0; i < n; i++) {
        const x = w * (0.12 + rand() * 0.72);
        const y = horizon + (kind === "marina" ? h * 0.02 : h * (0.03 + rand() * 0.12));
        const bw = w * 0.014;
        ctx.fillStyle = rgba(dark, 0.9);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + bw, y);
        ctx.lineTo(x + bw * 0.8, y + h * 0.008);
        ctx.lineTo(x + bw * 0.2, y + h * 0.008);
        ctx.closePath();
        ctx.fill();
        if (kind === "marina") {
          ctx.fillRect(x + bw * 0.48, y - h * 0.06, Math.max(1, w * 0.0015), h * 0.06);
        }
      }
    } else if (kind === "mine") {
      // headgear + dump silhouettes
      for (let i = 0; i < 2; i++) {
        const x = w * (0.16 + i * 0.5 + rand() * 0.1);
        const dh = h * 0.05;
        ctx.fillStyle = mix(pal.mid[1], pal.near[0], 0.4);
        ctx.beginPath();
        ctx.moveTo(x - w * 0.1, baseY);
        ctx.lineTo(x, baseY - dh);
        ctx.lineTo(x + w * 0.12, baseY);
        ctx.closePath();
        ctx.fill();
      }
      const hx = w * 0.7;
      ctx.strokeStyle = dark;
      ctx.lineWidth = Math.max(1.2, w * 0.002);
      ctx.beginPath();
      ctx.moveTo(hx, baseY);
      ctx.lineTo(hx + w * 0.008, baseY - h * 0.09);
      ctx.moveTo(hx + w * 0.03, baseY);
      ctx.lineTo(hx + w * 0.022, baseY - h * 0.09);
      ctx.moveTo(hx - w * 0.006, baseY - h * 0.09);
      ctx.lineTo(hx + w * 0.036, baseY - h * 0.09);
      ctx.stroke();
    } else if (kind === "church") {
      const x = w * 0.68;
      ctx.fillStyle = dark;
      ctx.fillRect(x, baseY - h * 0.045, w * 0.035, h * 0.05);
      ctx.beginPath();
      ctx.moveTo(x + w * 0.035, baseY - h * 0.045);
      ctx.lineTo(x + w * 0.035, baseY - h * 0.105);
      ctx.lineTo(x + w * 0.05, baseY - h * 0.105);
      ctx.lineTo(x + w * 0.05, baseY - h * 0.045);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(x + w * 0.034, baseY - h * 0.105);
      ctx.lineTo(x + w * 0.0425, baseY - h * 0.125);
      ctx.lineTo(x + w * 0.051, baseY - h * 0.105);
      ctx.closePath();
      ctx.fill();
    } else if (kind === "union") {
      const x = w * 0.34;
      ctx.fillStyle = dark;
      ctx.beginPath();
      ctx.moveTo(x, baseY);
      ctx.lineTo(x, baseY - h * 0.05);
      ctx.quadraticCurveTo(x + w * 0.09, baseY - h * 0.1, x + w * 0.18, baseY - h * 0.05);
      ctx.lineTo(x + w * 0.18, baseY);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x + w * 0.09, baseY - h * 0.075, h * 0.022, Math.PI, 0);
      ctx.fill();
    } else if (kind === "town" || kind === "rooftops") {
      const n = kind === "town" ? 9 : 6;
      let x = -w * 0.02;
      for (let i = 0; i < n; i++) {
        const bw = w * (0.035 + rand() * 0.05);
        const bh = h * (0.015 + rand() * 0.035);
        ctx.fillStyle = kind === "rooftops" ? mix("#e8e4da", pal.near[0], night ? 0.75 : 0.35) : dark;
        ctx.fillRect(x, baseY - bh, bw, bh + h * 0.01);
        if (kind === "rooftops") {
          ctx.beginPath();
          ctx.moveTo(x - bw * 0.08, baseY - bh);
          ctx.lineTo(x + bw * 0.5, baseY - bh - bh * 0.8);
          ctx.lineTo(x + bw * 1.08, baseY - bh);
          ctx.closePath();
          ctx.fillStyle = mix(pal.accent, "#20181a", night ? 0.7 : 0.25);
          ctx.fill();
        }
        if (lightOn && rand() > 0.5) {
          ctx.fillStyle = rgba(lightOn, 0.45);
          ctx.fillRect(x + bw * 0.3, baseY - bh * 0.6, bw * 0.2, bh * 0.3);
        }
        x += bw * (0.9 + rand() * 0.5);
      }
    } else if (kind === "vineyards") {
      ctx.strokeStyle = rgba(mix(pal.mid[1], "#000000", 0.25), 0.55);
      ctx.lineWidth = Math.max(1, w * 0.0015);
      for (let i = 0; i < 14; i++) {
        const y = baseY - h * 0.005 + i * h * 0.012;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y + h * 0.004);
        ctx.stroke();
      }
    }
  }
}

/* ------------------------------------------------------------------- frame */

export function drawFrame(ctx, scene, t) {
  const { w, h, horizon } = scene.geo;
  const m = scene.geo.m;
  const pal = scene.pal;

  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(scene.layers.sky, 0, 0);

  // sun rays sit behind the cloud deck
  drawSunRays(ctx, scene, t);

  // two cloud decks drift at different speeds for real parallax
  drawCloudDeck(ctx, scene.layers.cloudsFar, (t * scene.cloudSpeedFar * w) % w, 0, w);
  if (scene.layers.cloudsNear) {
    drawCloudDeck(ctx, scene.layers.cloudsNear, (t * scene.cloudSpeedNear * w) % w, h * 0.012, w);
  }

  ctx.drawImage(scene.layers.land, 0, 0);
  drawWaterCrests(ctx, scene, t);

  // water shimmer + light column
  if (scene.waterBand.active) {
    const top = scene.waterBand.top;
    const bottom = scene.waterBand.bottom;
    const span = bottom - top;
    const colX = scene.sunColumn.x * w;
    if (scene.sunColumn.strength > 0.05) {
      const g = ctx.createLinearGradient(0, top, 0, bottom);
      const tint = scene.night ? pal.moon : pal.sun;
      g.addColorStop(0, rgba(tint, 0.3 * scene.sunColumn.strength));
      g.addColorStop(1, rgba(tint, 0));
      ctx.fillStyle = g;
      const halfW = w * 0.1;
      for (let i = 0; i < 26; i++) {
        const y = top + span * (i / 26);
        const wob = Math.sin(t * 0.9 + i * 0.7) * w * 0.006;
        const ww = halfW * (0.35 + i / 20) * (0.85 + 0.15 * Math.sin(t * 1.7 + i));
        ctx.fillRect(colX - ww / 2 + wob, y, ww, Math.max(1, span * 0.008));
      }
    }
    // shimmer strokes
    const n = scene.batterySaver ? 26 : 60;
    for (let i = 0; i < n; i++) {
      const seed = i * 97.13;
      const y = top + span * (0.06 + ((i * 37) % 100) / 100 * 0.9);
      const x = ((Math.sin(seed) * 0.5 + 0.5) * w + t * (12 + (i % 7) * 6)) % w;
      const len = w * (0.02 + ((i * 13) % 10) / 100);
      const a = 0.05 + 0.09 * (0.5 + 0.5 * Math.sin(t * 1.6 + i));
      ctx.fillStyle = rgba(mix(pal.water[0], "#ffffff", 0.7), a * (0.4 + (y - top) / span));
      ctx.fillRect(x, y, len, Math.max(1, span * 0.006));
    }
    // rain ripples
    if (m.rain > 0.2 && !scene.batterySaver) {
      const rip = 26;
      for (let i = 0; i < rip; i++) {
        const phase = (t * 0.55 + i * 0.31) % 1;
        const x = ((i * 73) % 100) / 100 * w;
        const y = top + span * (0.1 + ((i * 41) % 90) / 100 * 0.85);
        ctx.strokeStyle = rgba("#dff1f6", (1 - phase) * 0.22);
        ctx.lineWidth = Math.max(0.7, h * 0.0012);
        ctx.beginPath();
        ctx.ellipse(x, y, phase * w * 0.018, phase * h * 0.006, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }

  drawMist(ctx, scene, t);
  drawBirds(ctx, scene, t);

  // foreground
  drawForegroundLayer(ctx, scene, t);

  // rain
  if (m.rain > 0.05) {
    const wind = 0.16 + m.wind * 0.4;
    ctx.lineWidth = Math.max(0.8, h * 0.0016);
    for (const d of scene.drops) {
      const y = ((d.y + t * d.speed * 0.55) % 1.05) * h;
      const x = ((d.x + t * d.speed * wind * 0.12) % 1.05) * w;
      const len = d.len * h;
      ctx.strokeStyle = rgba("#cfe6f2", d.a * (0.4 + m.rain * 0.6));
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - len * wind * 0.9, y + len);
      ctx.stroke();
    }
  }

  drawSplashes(ctx, scene, t);

  // sea spray
  for (const p of scene.spray) {
    const y = p.y * h - ((t * p.s * 30) % (h * 0.06));
    ctx.fillStyle = rgba("#eaf6fa", 0.16);
    ctx.beginPath();
    ctx.arc(p.x * w + Math.sin(t * 2 + p.y * 20) * w * 0.01, y, p.r, 0, Math.PI * 2);
    ctx.fill();
  }

  // fog bands
  if (scene.mood === "fog") {
    for (let i = 0; i < 3; i++) {
      const y = horizon - h * 0.05 + i * h * 0.06;
      const g = ctx.createLinearGradient(0, y - h * 0.06, 0, y + h * 0.06);
      const shift = Math.sin(t * 0.25 + i) * 0.15;
      g.addColorStop(0, rgba("#e6eef2", 0));
      g.addColorStop(0.5, rgba("#e6eef2", 0.3 - i * 0.06));
      g.addColorStop(1, rgba("#e6eef2", 0));
      ctx.fillStyle = g;
      ctx.fillRect(shift * w, y - h * 0.06, w, h * 0.12);
    }
  }

  // lightning
  const L = scene.lightning;
  L.next -= 1 / 60;
  if (L.next <= 0) {
    L.next = 3.5 + Math.random() * 7;
    L.flash = 1;
    L.bolt = makeBolt(scene.geo, Math.random);
    if (typeof L.onStrike === "function") L.onStrike();
  }
  if (L.flash > 0) {
    ctx.fillStyle = rgba("#dce9ff", L.flash * 0.42);
    ctx.fillRect(0, 0, w, h);
    if (L.bolt && L.flash > 0.35) {
      ctx.strokeStyle = rgba("#f2f7ff", L.flash * 0.9);
      ctx.lineWidth = Math.max(1.4, w * 0.0022);
      ctx.shadowColor = rgba("#bcd4ff", 0.9);
      ctx.shadowBlur = w * 0.02;
      ctx.beginPath();
      ctx.moveTo(L.bolt[0].x, L.bolt[0].y);
      for (const p of L.bolt) ctx.lineTo(p.x, p.y);
      ctx.stroke();
      ctx.shadowBlur = 0;
    }
    L.flash = Math.max(0, L.flash - 0.06);
  }

  drawGrade(ctx, scene);

  // fine grain: photographic texture, and no banding in the dark gradients
  if (scene.grain) {
    scene.grainPattern = scene.grainPattern || ctx.createPattern(scene.grain, "repeat");
    if (scene.grainPattern) {
      ctx.fillStyle = scene.grainPattern;
      ctx.fillRect(0, 0, w, h);
    }
  }

  // vignette for cinematic depth
  const vig = ctx.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.25, w * 0.5, h * 0.5, Math.max(w, h) * 0.78);
  vig.addColorStop(0, "rgba(0,0,0,0)");
  vig.addColorStop(1, "rgba(0,0,0,0.26)");
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, w, h);
}

function makeBolt(geo, rnd) {
  const { w, h, horizon } = geo;
  const x0 = w * (0.15 + rnd() * 0.7);
  const pts = [{ x: x0, y: h * 0.04 }];
  let x = x0;
  let y = h * 0.04;
  const steps = 9;
  for (let i = 0; i < steps; i++) {
    y += (horizon - h * 0.04) / steps;
    x += (rnd() - 0.5) * w * 0.045;
    pts.push({ x, y });
  }
  return pts;
}

function drawForegroundLayer(ctx, scene, t) {
  const { w, h } = scene.geo;
  const fg = scene.fg;
  const wind = scene.geo.m.wind;
  const sway = 0.35 + wind * 1.15;
  const base = fg.groundY;
  ctx.save();
  if (fg.kind === "palms") {
    for (const p of fg.items) {
      const x = p.x * w;
      const th = p.height * h;
      const bend = (p.lean + Math.sin(t * 0.9 + p.phase) * 0.05 * sway) * th * 0.5;
      ctx.strokeStyle = fg.color;
      ctx.lineWidth = Math.max(2, w * 0.005);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(x, base);
      ctx.quadraticCurveTo(x + bend * 0.4, base - th * 0.6, x + bend, base - th);
      ctx.stroke();
      const topX = x + bend;
      const topY = base - th;
      for (let f = 0; f < p.fronds; f++) {
        const a = -Math.PI / 2 + (f - (p.fronds - 1) / 2) * 0.44 + Math.sin(t * 1.4 + p.phase + f) * 0.06 * sway;
        const len = th * (0.34 + (f % 3) * 0.06);
        ctx.beginPath();
        ctx.moveTo(topX, topY);
        ctx.quadraticCurveTo(
          topX + Math.cos(a) * len * 0.6,
          topY + Math.sin(a) * len * 0.6,
          topX + Math.cos(a) * len,
          topY + Math.sin(a) * len + len * 0.35
        );
        ctx.lineWidth = Math.max(1.5, w * 0.0032);
        ctx.stroke();
      }
    }
  } else if (fg.kind === "acacia") {
    for (const p of fg.items) {
      const x = p.x * w;
      const th = p.height * h;
      const s = Math.sin(t * 0.8 + p.phase) * 0.012 * sway;
      ctx.fillStyle = fg.color;
      ctx.strokeStyle = fg.color;
      ctx.lineWidth = Math.max(1.6, w * 0.0035);
      ctx.beginPath();
      ctx.moveTo(x, base);
      ctx.quadraticCurveTo(x + th * 0.05, base - th * 0.5, x + th * (0.05 + s), base - th * 0.72);
      ctx.stroke();
      // flat crown
      ctx.beginPath();
      ctx.ellipse(x + th * 0.07, base - th * 0.78, th * 0.34, th * 0.11, s * 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(x + th * 0.02, base - th * 0.85, th * 0.22, th * 0.09, -s * 2, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (fg.kind === "oaks") {
    for (const p of fg.items) {
      const x = p.x * w;
      const r = p.r * h;
      const s = Math.sin(t * 0.7 + p.phase) * 0.02 * sway;
      ctx.fillStyle = fg.color;
      ctx.fillRect(x - r * 0.1, base - r * 1.6, r * 0.2, r * 1.7);
      ctx.beginPath();
      ctx.arc(x + s * r, base - r * 2, r, 0, Math.PI * 2);
      ctx.arc(x - r * 0.7, base - r * 1.6, r * 0.7, 0, Math.PI * 2);
      ctx.arc(x + r * 0.7, base - r * 1.6, r * 0.7, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    // grass / reeds / fynbos blades
    ctx.strokeStyle = fg.colorLight;
    for (const p of fg.items) {
      const x = p.x * w;
      const bh = p.height * h;
      const bend = p.bend * bh * 0.4 + Math.sin(t * 1.5 + p.phase + x * 0.004) * bh * 0.22 * sway;
      ctx.lineWidth = Math.max(0.8, p.width * (w / 1400));
      ctx.beginPath();
      ctx.moveTo(x, base);
      ctx.quadraticCurveTo(x + bend * 0.3, base - bh * 0.55, x + bend, base - bh);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/* ------------------------------------------------------------- animation */

export class StormStage {
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.options = { mood: "clear", time: "day", batterySaver: false, quality: "ultra", ...options };
    this.scene = null;
    this.raf = null;
    this.last = 0;
    this.t = 0;
    this.fps = 60;
    this._fpsAcc = 0;
    this._fpsFrames = 0;
    this.snap = null;
    this.fadeStart = 0;
    this.fadeDur = 0;
    this._frame = this._frame.bind(this);
  }

  setScene({ location, mood, time, batterySaver, quality }) {
    Object.assign(this.options, { location, mood, time, batterySaver, quality });
    this.rebuild(true);
  }

  resize(cssWidth, cssHeight, dpr = 1) {
    this.dpr = dpr;
    this.canvas.width = Math.round(cssWidth * dpr);
    this.canvas.height = Math.round(cssHeight * dpr);
    this.canvas.style.width = `${cssWidth}px`;
    this.canvas.style.height = `${cssHeight}px`;
    this.rebuild(false);
  }

  rebuild(snapshot = false) {
    const { location, mood, time, batterySaver, quality } = this.options;
    if (!location) return;

    // A cinematic dissolve: freeze the last frame, then fade the new scene in.
    if (snapshot && this.scene && this.canvas.width > 0 && this.canvas.height > 0) {
      if (!this.snap) this.snap = makeCanvas(this.canvas.width, this.canvas.height);
      if (this.snap.width !== this.canvas.width || this.snap.height !== this.canvas.height) {
        this.snap.width = this.canvas.width;
        this.snap.height = this.canvas.height;
      }
      const sg = this.snap.getContext("2d");
      sg.clearRect(0, 0, this.snap.width, this.snap.height);
      sg.drawImage(this.canvas, 0, 0);
      this.fadeStart = performance.now();
      this.fadeDur = 1000;
    }

    const next = buildScene({
      location,
      mood,
      time,
      width: this.canvas.width,
      height: this.canvas.height,
      batterySaver,
      quality,
    });
    next.lightning.onStrike = () => {
      if (typeof this.options.onLightning === "function") this.options.onLightning();
    };
    this.scene = next;
    this.drawOnce();
  }

  drawOnce() {
    if (!this.scene) return;
    drawFrame(this.ctx, this.scene, this.t);
    this._drawFade(performance.now());
  }

  _drawFade(now) {
    if (!this.snap || !this.fadeDur) return;
    const p = clamp((now - this.fadeStart) / this.fadeDur, 0, 1);
    if (p >= 1) {
      this.snap = null;
      this.fadeDur = 0;
      return;
    }
    this.ctx.save();
    this.ctx.globalAlpha = 1 - p * p;
    this.ctx.drawImage(this.snap, 0, 0);
    this.ctx.restore();
  }

  start() {
    if (this.raf) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this._frame);
  }

  stop() {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = null;
  }

  _frame(now) {
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.t += dt;

    const q = this.options.quality || (this.options.batterySaver ? "battery" : "ultra");
    const minInterval = q === "battery" ? 1000 / 30 : q === "balanced" ? 1000 / 45 : 0;
    if (!minInterval || now - (this._lastDraw || 0) >= minInterval) {
      this._lastDraw = now;
      drawFrame(this.ctx, this.scene, this.t);
      this._drawFade(now);

      // Measure frames actually drawn, so the readout reflects render cost
      // rather than the display's refresh rate.
      this._fpsAcc += (now - (this._fpsPrev || now)) / 1000;
      this._fpsPrev = now;
      this._fpsFrames++;
      if (this._fpsAcc >= 0.5) {
        this.fps = Math.round(this._fpsFrames / this._fpsAcc);
        this._fpsAcc = 0;
        this._fpsFrames = 0;
      }
    }
    this.raf = requestAnimationFrame(this._frame);
  }
}

/** One static frame, for thumbnails. */
export function renderThumbnail(canvas, location, mood, time, w, h, dpr = 1) {
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const scene = buildScene({ location, mood, time, width: canvas.width, height: canvas.height, batterySaver: true });
  drawFrame(canvas.getContext("2d"), scene, 1.5);
}

/* ------------------------------------------------------------- live layers */

/** Two copies of a cloud deck, so the drift wraps without a visible seam. */
function drawCloudDeck(ctx, layer, drift, y, w) {
  if (!layer) return;
  ctx.globalAlpha = 1;
  ctx.drawImage(layer, -drift, y);
  ctx.drawImage(layer, w - drift, y);
}

/** Soft volumetric rays fanning out of the sun on clear and partly cloudy days. */
function drawSunRays(ctx, scene, t) {
  const { w, h } = scene.geo;
  const m = scene.geo.m;
  const strength = scene.sunColumn.strength * (1 - Math.min(1, m.cover * 1.3));
  if (strength < 0.05 || scene.night) return;

  const cx = scene.sunColumn.x * w;
  const cy = scene.sunColumn.y * h;
  const len = Math.max(w, h) * 0.75;
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  const rays = 9;
  for (let i = 0; i < rays; i++) {
    const a = (i / rays) * Math.PI * 2 + t * 0.018;
    const grad = ctx.createLinearGradient(cx, cy, cx + Math.cos(a) * len, cy + Math.sin(a) * len);
    grad.addColorStop(0, rgba(scene.pal.sun, 0.055 * strength));
    grad.addColorStop(0.5, rgba(scene.pal.sun, 0.02 * strength));
    grad.addColorStop(1, rgba(scene.pal.sun, 0));
    ctx.fillStyle = grad;
    const spread = 0.035;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a - spread) * len, cy + Math.sin(a - spread) * len);
    ctx.lineTo(cx + Math.cos(a + spread) * len, cy + Math.sin(a + spread) * len);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

/** Long swell lines and foam, clipped to the water so they never touch land. */
function drawWaterCrests(ctx, scene, t) {
  const band = scene.waterBand;
  if (!band.active) return;
  const { w, h } = scene.geo;
  const m = scene.geo.m;
  const pal = scene.pal;
  const top = band.top;
  const bottom = band.bottom;
  const span = Math.max(1, bottom - top);

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, top, w, span);
  ctx.clip();

  const rows = scene.batterySaver ? 9 : 16;
  for (let i = 0; i < rows; i++) {
    const p = (i + 1) / rows;
    const y = top + span * Math.pow(p, 1.45);
    const amp = span * 0.004 * (0.5 + p * 2.4) * (0.5 + m.wind);
    const speed = 0.35 + p * 1.1;
    ctx.beginPath();
    const seg = 34;
    for (let k = 0; k <= seg; k++) {
      const x = (k / seg) * w;
      const yy = y + Math.sin((k / seg) * Math.PI * 4 + t * speed + i * 1.7) * amp;
      if (k === 0) ctx.moveTo(x, yy);
      else ctx.lineTo(x, yy);
    }
    ctx.strokeStyle = rgba(mix(pal.water[0], "#ffffff", 0.55), 0.05 + 0.1 * p);
    ctx.lineWidth = Math.max(0.7, h * 0.0011 * (0.6 + p));
    ctx.stroke();
  }

  const foam = scene.batterySaver ? 5 : 11;
  for (let i = 0; i < foam; i++) {
    const p = (i + 1) / foam;
    const y = top + span * Math.pow(p, 1.6);
    const x = (((i * 0.37 + t * 0.01 * (0.4 + p)) % 1) + 1) % 1 * w;
    const len = w * (0.05 + 0.08 * (1 - p));
    ctx.fillStyle = rgba("#eaf7fb", 0.05 + 0.09 * p * (0.5 + m.wind));
    ctx.fillRect(x, y, len, Math.max(1, h * 0.0016 * (0.7 + p)));
  }
  ctx.restore();
}

/** Low drifting mist that thickens with humidity, rain and fog. */
function drawMist(ctx, scene, t) {
  const mist = scene.mist || 0;
  if (mist < 0.03) return;
  const { w, h, horizon } = scene.geo;
  const tint = scene.dusk ? mix("#dfe9ee", scene.pal.accent, 0.3) : "#dfe9ee";
  const bands = 4;
  for (let i = 0; i < bands; i++) {
    const y = horizon - h * 0.02 + i * h * 0.035;
    const drift = Math.sin(t * 0.18 + i * 1.4) * w * 0.06;
    const grad = ctx.createLinearGradient(0, y - h * 0.05, 0, y + h * 0.05);
    grad.addColorStop(0, rgba(tint, 0));
    grad.addColorStop(0.5, rgba(tint, (0.06 + 0.12 * mist) * (1 - i * 0.12)));
    grad.addColorStop(1, rgba(tint, 0));
    ctx.fillStyle = grad;
    ctx.fillRect(drift - w * 0.1, y - h * 0.05, w * 1.2, h * 0.1);
  }
}

/** Distant birds wheeling across fair-weather skies. */
function drawBirds(ctx, scene, t) {
  if (!scene.birds || !scene.birds.length) return;
  const { w, h } = scene.geo;
  ctx.save();
  ctx.strokeStyle = rgba(scene.night ? "#dbe6ff" : "#0b1420", 0.42);
  ctx.lineWidth = Math.max(1, h * 0.0015);
  ctx.lineCap = "round";
  for (const b of scene.birds) {
    const x = ((((b.x + t * b.speed) % 1.1) + 1.1) % 1.1 - 0.05) * w;
    const y = (b.y + Math.sin(t * 0.4 + b.phase) * 0.012) * h;
    const s = b.size * Math.min(w, h) * 0.008;
    const flap = Math.sin(t * b.flap + b.phase);
    ctx.beginPath();
    ctx.moveTo(x - s, y + s * 0.35 * flap);
    ctx.quadraticCurveTo(x - s * 0.4, y - s * 0.3 * flap, x, y);
    ctx.quadraticCurveTo(x + s * 0.4, y - s * 0.3 * flap, x + s, y + s * 0.35 * flap);
    ctx.stroke();
  }
  ctx.restore();
}

/** Raindrops breaking on the ground: small rings with a quick upward flick. */
function drawSplashes(ctx, scene, t) {
  if (!scene.splashes || !scene.splashes.length) return;
  const { w, h } = scene.geo;
  const rain = scene.geo.m.rain;
  ctx.save();
  for (const s of scene.splashes) {
    const p = ((s.phase + t * s.speed * 0.7) % 1 + 1) % 1;
    const x = s.x * w;
    const y = s.y * h;
    const r = p * s.size * h * 0.006;
    ctx.strokeStyle = rgba("#dff1f6", (1 - p) * 0.3 * rain);
    ctx.lineWidth = Math.max(0.6, h * 0.001);
    ctx.beginPath();
    ctx.ellipse(x, y, r * 1.6, r * 0.5, 0, 0, Math.PI * 2);
    ctx.stroke();
    if (p < 0.35) {
      ctx.fillStyle = rgba("#eaf7fb", (1 - p * 2.8) * 0.25 * rain);
      ctx.fillRect(x - r * 0.1, y - r * 2.2, Math.max(1, w * 0.0012), r * 2.2);
    }
  }
  ctx.restore();
}

/** Final colour grade: cool storms, warm dusk, deep night. */
function drawGrade(ctx, scene) {
  const { w, h } = scene.geo;
  const m = scene.geo.m;
  let tint = null;
  let alpha = 0;
  if (scene.night) {
    tint = "#0a1730";
    alpha = 0.1;
  } else if (scene.dusk) {
    tint = "#ff9d5c";
    alpha = 0.06;
  } else if (m.dark > 0.15) {
    tint = "#1a2a3d";
    alpha = 0.06 + m.dark * 0.08;
  }
  if (!tint) return;
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, rgba(tint, alpha));
  g.addColorStop(0.55, rgba(tint, alpha * 0.4));
  g.addColorStop(1, rgba(tint, alpha * 0.15));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}
