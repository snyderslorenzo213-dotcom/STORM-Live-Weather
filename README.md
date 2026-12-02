🌩️ STORM LIVE WEATHER

Advanced Real-Time Weather Monitoring & Forecasting

STORM Live Weather is an ambitious weather technology project designed to bring powerful, real-time weather information, storm monitoring and forecasting into one modern platform.

Our vision is to create a professional weather application with beautiful 4K visuals, live weather updates, advanced radar monitoring and intelligent severe-weather alerts.

🌍 Core Features

- Real-time weather conditions.
- Live temperature and feels-like readings.
- Rainfall and precipitation monitoring.
- Wind speed and direction.
- Severe weather alerts and warnings.
- Thunderstorm tracking.
- Weather radar visualisation.
- Hourly and extended forecasts.
- Atmospheric pressure and humidity.
- Modern, high-resolution weather interface.

---

🖼️ SOUTH AFRICAN 4K LIVE WALLPAPERS

STORM ships a complete live-wallpaper system: 36 South African locations, in all nine
provinces, that animate on the home screen and follow the real weather.

**What it does**

- **Set as wallpaper** — the app opens Android's own live-wallpaper preview first; nothing is
  applied until the user confirms. The animated scene runs on the **home screen**. Android has
  no standard live-wallpaper slot for the lock screen alone, so STORM sets a matching still
  frame there on Android 7+. The preview screen shows whether STORM is actually the current
  wallpaper, so an in-app preview is never mistaken for an applied one.
  Details: [NATIVE_ANDROID.md](NATIVE_ANDROID.md).
- **Live or manual** — *Auto live weather* drives the scene from the actual forecast for the
  chosen town (rain when it rains, storm clouds and lightning when there is a thunderstorm,
  clear mountain light when it is clear). *Manual* lets the user pin any scene and any time of
  day. A scene is only ever labelled "live" when it is showing real, current conditions.
- **Quality profiles** — Ultra (60 fps), Balanced (45 fps) and Battery (30 fps, lighter
  particles). Scenes are always baked at the surface's native resolution, so no profile
  upscales. The wallpaper stops rendering entirely when it is not visible.
- **Weather-responsive ambience** — rain, thunder, wind, ocean, birds and night crickets are
  synthesised on the device and matched to the scene, with per-source toggles and volumes under
  one master mute, plus manual previews. Android gives wallpaper services no dependable audio
  focus, so ambience plays in the STORM preview rather than the wallpaper.
- **Portrait by nature** — every scene is drawn for the screen it runs on, so it fills a phone
  in portrait and a 4K display at 3840 × 2160 without cropping or upscaling.

**The locations**

Eastern Cape: Jeffreys Bay, Gqeberha, Humansdorp, St Francis Bay, Cape St Francis, East London,
Mthatha, Port Alfred · Western Cape: Cape Town, Stellenbosch, George, Knysna, Mossel Bay,
Hermanus · Gauteng: Johannesburg, Soweto, Alexandra, Pretoria, Tembisa, Katlehong,
Eldorado Park · KwaZulu-Natal: Durban, Umlazi, KwaMashu, Richards Bay · Free State:
Bloemfontein, Welkom · Northern Cape: Kimberley, Upington · Limpopo: Polokwane, Seshego ·
Mpumalanga: Mbombela, Nelspruit, Emalahleni · North West: Rustenburg, Mahikeng.

**Township Beauty** is its own collection: hillside homes, church steeples, school grounds,
street trees, spaza stoops and long golden light — the character, colour and community of
South African neighbourhoods, never poverty or stereotype.

**How the visuals work**

Scenes are original artwork drawn by a procedural renderer
(`app/src/main/java/com/storm/liveweather/render/SceneRenderer.kt`): palette-driven skies,
terrain profiles, water, structures and weather effects, baked into layers once and animated
cheaply per frame. Because the scene is generated rather than photographed, it renders at the
display's true resolution — no stock imagery, no watermarks, no upscaled "4K" labels.

`preview-web/` is the Wallpaper Studio: the same scene engine running in a browser, wired to
the same `assets/locations.json` catalogue and the same live weather, so every scene can be
reviewed and exported at 3840 × 2160 before it ever reaches a phone.

**Free, and staying free**

No subscriptions, no premium locations, no locked scenes, no paid downloads, no in-app
purchases. Weather comes from [Open-Meteo](https://open-meteo.com/), which needs no API key
and is free for non-commercial use; responses are cached for 15 minutes and the wallpaper
refreshes at most every 30 minutes, so STORM stays inside the free tier instead of running up
a bill. Every asset, its source, creator, licence and permitted use is recorded in
`app/src/main/assets/licences.json` and shown in the app's licensing section.

🎯 Our Vision

To build a reliable, visually impressive and intelligent weather platform that makes advanced weather information accessible to everyone.

📱 Development Platform

STORM is built for Android (Kotlin, Jetpack Compose, minSdk 24) with a long-term goal of
delivering a polished mobile weather experience.

🚀 Building

```
gradle assembleDebug          # needs JDK 17 and Android SDK 35
```

CI (`.github/workflows/android.yml`) builds the debug APK on every push to `main` and uploads
`STORM-Live-Weather-APK`.

---

STORM LIVE WEATHER

See the weather. Understand the storm. Stay ahead. 🌩️
