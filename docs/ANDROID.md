# Android integration

EVA's web interface is the product surface; the Android shell turns it into an installable app and adds the capabilities a browser cannot have.

## Project

`android/` is a Gradle 8.9 / Kotlin 2.0 project:

- `compileSdk 35`, `minSdk 26`, `targetSdk 35`, `arm64-v8a`
- `MainActivity` hosts the EVA UI in a WebView and loads `BuildConfig.EVA_WEB_URL`
- `EvaBridge` is exposed as `window.EvaNative`
- `LocalInference` is the llama.cpp JNI interface (not bundled yet)

The shell needs the address of your EVA server. It asks on first launch and
stores it on the device; if the address stops responding it shows that screen
again so you can correct it. To bake the address into the APK instead:

```bash
cd android
gradle assembleDebug -PevaWebUrl=https://your-eva-host
```

Or set `evaWebUrl` in `android/gradle.properties`.

## Build in CI

`.github/workflows/android.yml` installs JDK 17, the Android SDK, Gradle 8.9, builds `assembleDebug` and uploads `EVA-companion-apk`. Download the artifact from the workflow run — this workspace has no Android SDK, so no APK is produced here.

## Native bridge

| Method | Purpose |
| --- | --- |
| `getPlatform()`, `getVersion()`, `getCapabilities()` | Capability reporting |
| `speak(text)`, `stopSpeaking()` | TextToSpeech (UK English) |
| `startListening()`, `stopListening()` | SpeechRecognizer with partial results |
| `execute(kind, payloadJson)` | Runs an **approved** phone action |

`execute` supports `open_app`, `open_settings`, `whatsapp_message`, `call_contact`, `send_sms`, `create_reminder`, `calendar_event`, `notification`. It returns JSON with `ok` and either `message` or `error`, which the web app stores on the action record.

Speech events are pushed into the page as `eva:native-speech` custom events (`started`, `interim`, `final`, `end`, `error`), so the same UI works with browser or native voice.

## Approval flow

1. The user proposes an action in Phone Assistant (stored as `pending`).
2. The user approves it (`approved`).
3. The web app calls `EvaNative.execute(...)` and posts the result back (`completed`/`failed`).

In a browser there is no bridge, so the UI says execution needs the Android app. It never pretends the action happened.

## Permissions

`INTERNET`, `RECORD_AUDIO`, `POST_NOTIFICATIONS`, `READ_CONTACTS`, `CALL_PHONE`, `SEND_SMS`, `READ_CALENDAR`, `WRITE_CALENDAR`, `READ_MEDIA_IMAGES`.

Each is requested at the moment of use, never on launch. Calls use `ACTION_DIAL` so the user confirms; SMS falls back to the messaging app when `SEND_SMS` is not granted.

## Local inference path

1. Ship the llama.cpp native library (`libeva-llama.so`, arm64-v8a) and implement the three JNI methods in `LocalInference.kt`.
2. Store Q4_K_M GGUF models in app-private storage; start with a ~1 GB model for 6 GB devices.
3. `LocalInference.isAvailable()` then returns true and the capability report changes; until then EVA keeps using the configured runtime and says so.

Cleartext traffic is enabled for local runtimes on the LAN. Disable it for a production build if you only use HTTPS.
