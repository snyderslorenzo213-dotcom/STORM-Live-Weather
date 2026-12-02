# Android live wallpaper support — what is native, what is not

This note records what Android actually allows, so STORM never presents a browser
preview or an in-app animation as an applied wallpaper.

## Home screen — live wallpaper: supported

STORM implements a real `WallpaperService`
(`app/src/main/java/com/storm/liveweather/wallpaper/StormWallpaperService.kt`).
The app opens the system preview with
`WallpaperManager.ACTION_CHANGE_LIVE_WALLPAPER`; Android draws its own preview and
the wallpaper changes **only** after the user confirms there.

- Works on Android 4.4+ (API 19+). STORM's `minSdk` is 24 (Android 7.0) and it
  targets API 35, so the supported range is Android 7.0–15.
- The engine stops drawing when the wallpaper is not visible
  (`onVisibilityChanged`), which is the single biggest battery saving.
- Frames are paced by the chosen quality profile: Ultra 60 fps, Balanced 45 fps,
  Battery 30 fps with lighter particles. Scenes are always baked at the surface's
  native resolution, so no profile upscales the image.

## Lock screen — live wallpaper: not a standard Android API

Android exposes `WallpaperManager.FLAG_LOCK` for **still** images only. There is no
public `WallpaperService` slot for the lock screen alone, and manufacturers do not
provide one consistently.

What STORM does instead:

- `setLockScreenStill()` renders the same scene and sets it as the lock-screen
  image on Android 7+ (`WallpaperManager.setBitmap(..., FLAG_LOCK)`).
- On Huawei EMUI (and most other skins) the lock screen therefore shows a still
  frame of the live scene, not the animation. Any claim of an animated lock screen
  would require an OEM-specific integration that is not available through the
  standard SDK.

## Preview vs applied — how STORM distinguishes them

- **In-app preview** (`PreviewScreen` / the browser Studio) is an animation inside
  STORM. It never changes the device wallpaper.
- **System preview** is Android's own screen, opened by *Set as home screen
  wallpaper*. Nothing is applied until the user taps *Set wallpaper*.
- **Applied** is confirmed by reading
  `WallpaperManager.wallpaperInfo?.packageName == packageName`
  (`WallpaperController.isApplied`). The preview screen shows
  “STORM is your live wallpaper” only when that is true; otherwise it says
  “Preview only — not applied to your home screen yet”.

## Ambient sound — app only, not the wallpaper

Android gives wallpaper services no dependable audio focus, and a wallpaper that
plays sound would be muted or killed by most devices. STORM's ambience therefore
runs in the app preview:

- `app/src/main/java/com/storm/liveweather/audio/AmbientSoundEngine.kt` streams a
  single `AudioTrack` filled by one synthesis thread — filtered noise for rain,
  wind, ocean and crickets, oscillators for birdsong, an envelope-shaped rumble
  for thunder. No audio files are downloaded or shipped.
- Each source has its own toggle and volume, under one master mute. The mix
  follows the scene's mood, daylight, wind and whether the location has water.
- The browser Studio uses the same design with the Web Audio API
  (`preview-web/audio.js`).

## Huawei / EMUI performance notes

- EMUI's battery optimisation can freeze or kill live wallpapers in the
  background. Excluding STORM from optimisation (Settings → Battery → App launch →
  Manage manually, allow secondary launch) keeps the home screen animating.
- STORM never fetches weather from the wallpaper in the background: it refreshes
  at most every 30 minutes while visible and caches the last response.
- Quality profiles are the supported way to trade frame rate and particle density
  for battery life. Battery is the recommended profile for all-day use.
- Long-term battery behaviour on real Huawei hardware still needs measurement on a
  device; the sandbox cannot run an Android runtime.

## 4K honesty

- On-device scenes are baked at the wallpaper surface's real pixel size. They are
  labelled 4K only when that surface is 3840 × 2160 or larger.
- The Studio's *Export at 4K UHD* renders a fresh 3840 × 2160 frame from the same
  geometry — it is rendered at that size, never upscaled from a smaller image.
- There is no stock photography and no watermarked preview in the collection.

## Building and installing

```
gradle assembleDebug        # JDK 17 + Android SDK 35
```

The debug APK is written to `app/build/outputs/apk/debug/app-debug.apk`. CI
(`.github/workflows/android.yml`) builds and uploads it on every push to `main`.
A debug APK is self-signed; uninstall any previous STORM build before installing a
new one so the signing keys match.
