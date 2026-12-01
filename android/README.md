# EVA Android shell

This is a real Gradle project, not a mockup. It wraps the hosted EVA interface and adds native capabilities.

## Build

```bash
cd android
gradle assembleDebug
# APK: app/build/outputs/apk/debug/app-debug.apk
```

On first launch the app asks for the address of your EVA server and remembers it
on the device (it re-opens that screen if the address stops responding). To skip
that screen, bake the address into the build:

```bash
gradle assembleDebug -PevaWebUrl=https://your-eva-host
```

Requires JDK 17 and Android SDK 35. The GitHub Actions workflow (`.github/workflows/android.yml`) does this automatically and uploads `EVA-companion-apk` as an artifact.

This repository's development sandbox has no Android SDK, so the APK is built in CI — not here.

## What is native vs web

- Native: microphone, text-to-speech, app launch, settings, dialler, SMS, calendar/alarm, notifications, and the local-inference interface.
- Web: the entire UI, conversations, memory, files, research, plugins and settings.
- Not bundled yet: the llama.cpp engine. `LocalInference.isAvailable()` is false until the native library is linked; EVA reports local inference as unavailable rather than simulating it.

See `../docs/ANDROID.md` for the bridge API and approval flow.
