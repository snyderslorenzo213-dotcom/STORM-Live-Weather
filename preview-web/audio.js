/**
 * STORM ambient sound engine.
 *
 * Every sound is synthesised in the browser with the Web Audio API — filtered
 * noise beds for rain, wind, ocean and night, oscillators for birdsong and
 * envelope-shaped noise for thunder. Nothing is streamed or downloaded, so the
 * ambience costs no data, can never be a stock recording, and follows the live
 * weather with no loading gap.
 *
 * Each source has its own gain bus, so it can be toggled and mixed separately
 * under one master mute.
 */

const STORAGE_KEY = "storm:sound:v1";

export const SOUND_DEFS = [
  { id: "rain", label: "Rain", hint: "Steady rainfall and fine drips" },
  { id: "thunder", label: "Thunder", hint: "Distant rumbles and close cracks" },
  { id: "wind", label: "Wind", hint: "Breeze through grass and trees" },
  { id: "ocean", label: "Ocean", hint: "Swell breaking on the shoreline" },
  { id: "birds", label: "Birds", hint: "Daytime birdsong on clear days" },
  { id: "night", label: "Night", hint: "Crickets after dark" },
];

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function defaults() {
  return {
    master: 0.7,
    muted: false,
    enabled: { rain: true, thunder: true, wind: true, ocean: true, birds: true, night: true },
    volume: { rain: 0.6, thunder: 0.7, wind: 0.5, ocean: 0.55, birds: 0.5, night: 0.45 },
  };
}

function loadSettings() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    if (!raw) return defaults();
    const base = defaults();
    return {
      master: typeof raw.master === "number" ? clamp(raw.master, 0, 1) : base.master,
      muted: !!raw.muted,
      enabled: { ...base.enabled, ...(raw.enabled || {}) },
      volume: { ...base.volume, ...(raw.volume || {}) },
    };
  } catch {
    return defaults();
  }
}

export class AmbientSound {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.buses = {};
    this.whiteBuffer = null;
    this.brownBuffer = null;
    this.running = false;
    this.preview = null;
    this.birdTimer = null;
    this.settings = loadSettings();
    this.weather = { mood: "clear", isDay: true, wind: 0.2, hasWater: false };
    this.mix = { rain: 0, thunder: 0, wind: 0, ocean: 0, birds: 0, night: 0 };
  }

  save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.settings));
    } catch {
      /* storage may be unavailable in private mode */
    }
  }

  async ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) throw new Error("Web Audio is not available in this browser");
      this.ctx = new AC();
      this._build();
    }
    if (this.ctx.state === "suspended") {
      // Resume is gesture-gated. Never await it: a browser that blocks audio can
      // leave the promise pending forever, which would freeze the sound controls.
      try {
        const p = this.ctx.resume();
        if (p && typeof p.catch === "function") p.catch(() => {});
      } catch {
        /* a gesture is still required */
      }
    }
    return this.ctx;
  }

  _noiseBuffer(kind) {
    const c = this.ctx;
    const len = Math.floor(c.sampleRate * 4);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      if (kind === "brown") {
        last = (last + 0.02 * white) / 1.02;
        data[i] = clamp(last * 3.2, -1, 1);
      } else {
        data[i] = white * 0.8;
      }
    }
    return buf;
  }

  _loop(buffer) {
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.start();
    return src;
  }

  _build() {
    const c = this.ctx;
    this.master = c.createGain();
    this.master.gain.value = 0;
    this.master.connect(c.destination);

    this.whiteBuffer = this._noiseBuffer("white");
    this.brownBuffer = this._noiseBuffer("brown");

    /* rain: high hiss over a lower patter */
    const rainGain = c.createGain();
    rainGain.gain.value = 0;
    const rainSrc = this._loop(this.whiteBuffer);
    const rainHp = c.createBiquadFilter();
    rainHp.type = "highpass";
    rainHp.frequency.value = 700;
    const rainLp = c.createBiquadFilter();
    rainLp.type = "lowpass";
    rainLp.frequency.value = 6500;
    rainSrc.connect(rainHp);
    rainHp.connect(rainLp);
    rainLp.connect(rainGain);
    const rainLow = this._loop(this.brownBuffer);
    const rainBp = c.createBiquadFilter();
    rainBp.type = "bandpass";
    rainBp.frequency.value = 1400;
    rainBp.Q.value = 0.6;
    const rainLowGain = c.createGain();
    rainLowGain.gain.value = 0.5;
    rainLow.connect(rainBp);
    rainBp.connect(rainLowGain);
    rainLowGain.connect(rainGain);
    rainGain.connect(this.master);
    this.buses.rain = rainGain;

    /* wind: brown noise through a slowly wandering band */
    const windGain = c.createGain();
    windGain.gain.value = 0;
    const windSrc = this._loop(this.brownBuffer);
    const windBp = c.createBiquadFilter();
    windBp.type = "bandpass";
    windBp.frequency.value = 420;
    windBp.Q.value = 0.7;
    const windTrem = c.createGain();
    windTrem.gain.value = 0.65;
    windSrc.connect(windBp);
    windBp.connect(windTrem);
    windTrem.connect(windGain);
    windGain.connect(this.master);

    const windLfo = c.createOscillator();
    windLfo.frequency.value = 0.08;
    const windLfoGain = c.createGain();
    windLfoGain.gain.value = 180;
    windLfo.connect(windLfoGain);
    windLfoGain.connect(windBp.frequency);
    windLfo.start();

    const windTremLfo = c.createOscillator();
    windTremLfo.frequency.value = 0.13;
    const windTremDepth = c.createGain();
    windTremDepth.gain.value = 0.22;
    windTremLfo.connect(windTremDepth);
    windTremDepth.connect(windTrem.gain);
    windTremLfo.start();
    this.buses.wind = windGain;

    /* ocean: deep noise swelling like a long set */
    const oceanGain = c.createGain();
    oceanGain.gain.value = 0;
    const oceanSrc = this._loop(this.brownBuffer);
    const oceanLp = c.createBiquadFilter();
    oceanLp.type = "lowpass";
    oceanLp.frequency.value = 520;
    const oceanTrem = c.createGain();
    oceanTrem.gain.value = 0.55;
    oceanSrc.connect(oceanLp);
    oceanLp.connect(oceanTrem);
    oceanTrem.connect(oceanGain);
    oceanGain.connect(this.master);

    const oceanLfo = c.createOscillator();
    oceanLfo.frequency.value = 0.09;
    const oceanDepth = c.createGain();
    oceanDepth.gain.value = 0.42;
    oceanLfo.connect(oceanDepth);
    oceanDepth.connect(oceanTrem.gain);
    oceanLfo.start();
    this.buses.ocean = oceanGain;

    /* night: narrow-band crickets with a fast tremolo */
    const nightGain = c.createGain();
    nightGain.gain.value = 0;
    const nightSrc = this._loop(this.whiteBuffer);
    const nightBp = c.createBiquadFilter();
    nightBp.type = "bandpass";
    nightBp.frequency.value = 4300;
    nightBp.Q.value = 14;
    const nightTrem = c.createGain();
    nightTrem.gain.value = 0.35;
    nightSrc.connect(nightBp);
    nightBp.connect(nightTrem);
    nightTrem.connect(nightGain);
    nightGain.connect(this.master);

    const nightLfo = c.createOscillator();
    nightLfo.frequency.value = 6.2;
    const nightDepth = c.createGain();
    nightDepth.gain.value = 0.35;
    nightLfo.connect(nightDepth);
    nightDepth.connect(nightTrem.gain);
    nightLfo.start();
    this.buses.night = nightGain;
  }

  /* ------------------------------------------------------------- settings */

  setMaster(value) {
    this.settings.master = clamp(value, 0, 1);
    this.save();
    this.applyMix();
  }

  setMuted(muted) {
    this.settings.muted = !!muted;
    this.save();
    this.applyMix();
  }

  setEnabled(id, on) {
    this.settings.enabled[id] = !!on;
    this.save();
    this.applyMix();
  }

  setVolume(id, value) {
    this.settings.volume[id] = clamp(value, 0, 1);
    this.save();
    this.applyMix();
  }

  /* --------------------------------------------------------------- weather */

  setWeather({ mood, isDay, wind, hasWater }) {
    this.weather = {
      mood: mood || "clear",
      isDay: isDay !== false,
      wind: clamp(Number(wind) || 0, 0, 1),
      hasWater: !!hasWater,
    };
    this.applyMix();
  }

  _targets() {
    const { mood, isDay, wind, hasWater } = this.weather;
    return {
      rain: mood === "storm" ? 0.9 : mood === "rain" ? 0.62 : mood === "cloudy" ? 0.05 : 0,
      wind: clamp(0.06 + wind * 0.5 + (mood === "storm" ? 0.25 : 0), 0, 1),
      ocean: hasWater ? 0.3 + wind * 0.4 : 0,
      birds: isDay && (mood === "clear" || mood === "partly") && wind < 0.75 ? 0.5 : 0,
      night: isDay ? 0 : 0.5,
    };
  }

  applyMix() {
    if (!this.ctx) return;
    const levels = this._targets();
    const mood = this.weather.mood;
    this.mix = {
      ...levels,
      thunder: mood === "storm" ? 1 : mood === "rain" ? 0.2 : 0,
    };

    const now = this.ctx.currentTime;
    const preview = this.preview && this.preview.until > Date.now() ? this.preview.id : null;
    const masterOn = this.running && !this.settings.muted;

    for (const id of ["rain", "wind", "ocean", "night"]) {
      const bus = this.buses[id];
      if (!bus) continue;
      let level = levels[id] || 0;
      if (preview === id) level = Math.max(level, 0.85);
      const on = masterOn && (this.settings.enabled[id] !== false || preview === id);
      const target = on ? level * (this.settings.volume[id] ?? 0.6) * 0.7 : 0;
      bus.gain.setTargetAtTime(target, now, 0.35);
    }

    this.master.gain.setTargetAtTime(masterOn ? this.settings.master : 0, now, 0.2);
    this._scheduleBirds();
  }

  /* ---------------------------------------------------------------- events */

  playThunder(intensity = 1) {
    if (!this.ctx || !this.running || this.settings.muted) return;
    if (this.settings.enabled.thunder === false) return;
    if (this.ctx.state !== "running") return;

    const c = this.ctx;
    const t0 = c.currentTime + 0.6 + Math.random() * 1.6;
    const peak = clamp((0.35 + 0.45 * intensity) * (this.settings.volume.thunder ?? 0.7), 0.02, 1);

    // long low rumble
    const src = c.createBufferSource();
    src.buffer = this.brownBuffer;
    const lp = c.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 150 + Math.random() * 60;
    const g = c.createGain();
    g.gain.value = 0.0001;
    src.connect(lp);
    lp.connect(g);
    g.connect(this.master);
    const dur = 2.2 + Math.random() * 1.4;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + 0.08);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.start(t0);
    src.stop(t0 + dur + 0.1);

    // close crack
    const cs = c.createBufferSource();
    cs.buffer = this.whiteBuffer;
    const bp = c.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 1100;
    bp.Q.value = 0.8;
    const cg = c.createGain();
    cg.gain.value = 0.0001;
    cs.connect(bp);
    bp.connect(cg);
    cg.connect(this.master);
    cg.gain.setValueAtTime(0.0001, t0);
    cg.gain.exponentialRampToValueAtTime(peak * 0.5, t0 + 0.02);
    cg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.18);
    cs.start(t0);
    cs.stop(t0 + 0.25);
  }

  _chirp() {
    if (!this.ctx || this.ctx.state !== "running" || this.settings.muted) return;
    const c = this.ctx;
    const now = c.currentTime;
    const notes = 2 + Math.floor(Math.random() * 3);
    for (let i = 0; i < notes; i++) {
      const t0 = now + i * 0.16 + Math.random() * 0.05;
      const base = 2100 + Math.random() * 900;
      const osc = c.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(base, t0);
      osc.frequency.exponentialRampToValueAtTime(base * 1.35, t0 + 0.07);
      osc.frequency.exponentialRampToValueAtTime(base * 0.95, t0 + 0.14);
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.05 * (this.settings.volume.birds ?? 0.5), t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.16);
      osc.connect(g);
      g.connect(this.master);
      osc.start(t0);
      osc.stop(t0 + 0.2);
    }
  }

  _scheduleBirds() {
    clearTimeout(this.birdTimer);
    this.birdTimer = null;
    if (!this.running || this.settings.muted || this.settings.enabled.birds === false) return;
    const previewing = this.preview && this.preview.id === "birds" && this.preview.until > Date.now();
    if (!(this._targets().birds > 0 || previewing)) return;
    this.birdTimer = setTimeout(() => {
      this._chirp();
      this._scheduleBirds();
    }, 1800 + Math.random() * 4500);
  }

  /* ------------------------------------------------------------- lifecycle */

  async enable() {
    await this.ensure();
    this.running = true;
    this.applyMix();
    return true;
  }

  stop() {
    this.running = false;
    this.preview = null;
    clearTimeout(this.birdTimer);
    this.birdTimer = null;
    this.applyMix();
  }

  async previewSound(id) {
    await this.enable();
    if (id === "thunder") {
      this.playThunder(1);
      return;
    }
    if (id === "birds") {
      this._chirp();
      return;
    }
    this.preview = { id, until: Date.now() + 4500 };
    this.applyMix();
    setTimeout(() => {
      if (this.preview && this.preview.until <= Date.now()) {
        this.preview = null;
        this.applyMix();
      }
    }, 4600);
  }

  state() {
    return {
      running: this.running,
      settings: this.settings,
      mix: this.mix,
      weather: this.weather,
    };
  }
}
