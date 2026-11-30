# EVA — Personal AI Companion

EVA is a full-stack personal AI companion: a React client, a Node/Express API with PostgreSQL, a provider-independent AI engine (cloud + local), long-term memory, voice, vision, research, plugins/MCP tools, and a Kotlin Android shell with a native bridge.

The guiding rule is honesty: EVA never claims to have done something, or to have accessed something, that a tool result in the conversation does not prove.

## What is in this repository

```
web/                 React 18 + Vite client (premium dark UI, 10 sections)
server/              Express API, Postgres schema, AI router, memory, voice, files,
                     research, plugins, MCP client, approvals, local runtime management
android/             Kotlin Android shell (WebView + native bridge + local-inference interface)
docs/                Architecture and Android integration notes
.github/workflows/   Android APK build (GitHub Actions)
```

## Run it locally

Everything runs in Docker Compose. The client is served on **http://localhost:3000** and proxies `/api` to the API service, so sessions are same-origin.

```bash
# one-time: generate the encryption key used for provider credentials
export APP_ENCRYPTION_KEY="$(openssl rand -base64 32)"

docker compose -f docker-compose.base44.yml up -d --build
```

Then open http://localhost:3000, create an account, and add a provider in **Settings → Providers**:

- OpenAI-compatible (OpenAI, Groq, Together, OpenRouter, DeepSeek, a gateway…)
- Anthropic
- Local runtime (Ollama / llama.cpp) — no key, manage models in **Settings → Offline AI**

Without a provider, chat returns a clear error instead of a fabricated answer. That is deliberate.

## Feature status

| Area | Status | Notes |
| --- | --- | --- |
| Accounts, sessions, per-user data isolation | Working | bcrypt, httpOnly session cookies, CSRF header guard |
| Provider management + encrypted keys | Working | AES-256-GCM at rest, masked in the API |
| Streaming chat, context, tools, fallback | Working | Needs a configured provider |
| Task router (reasoning/chat/vision/coding/translation/summarisation/research) | Working | Per-task provider + model |
| Long-term memory | Working | Dashboard, search, edit, delete, pause, summarise |
| Avatar (expressions, blinking, lip movement, states) | Working | Live vector animation, not a static image |
| Voice (STT + TTS, accent, rate, pitch, volumes, mute, hands-free) | Working in Chrome/Edge and in the Android shell | Browser engine by default |
| Whisper / Piper integration | Working when configured | Any compatible HTTP server |
| Files, PDF/text extraction, document Q&A, image analysis | Working | Vision analysis needs a vision model |
| Image generation | Working when the provider supports it | Uses the provider's image endpoint |
| Web research with citations | Working with a Brave/Tavily key | Without one, answers are labelled unverified |
| Plugins with declared permissions | Working | Built-in tools + generic HTTP bridge |
| MCP servers | Working | Streamable HTTP, tools discovered live |
| Phone assistant approvals | Working | Execution requires the Android app |
| Android APK | Built in GitHub Actions | Not compiled in this workspace |
| On-device GGUF inference | Interface prepared | `LocalInference.kt`; not simulated |

## Security model

- Passwords hashed with bcrypt (cost 12); sessions stored as SHA-256 hashes.
- Every query is scoped by `user_id`; one account cannot read another's conversations, memories or files.
- Provider keys, integration keys, plugin configs and MCP headers are encrypted with AES-256-GCM (`APP_ENCRYPTION_KEY`) and never returned to the browser.
- State-changing requests require the `x-eva-client: web` header (CSRF hardening on top of SameSite cookies).
- URL fetching blocks private/loopback addresses (SSRF guard).
- Data export and full account deletion are built into the privacy dashboard.

## Development

```bash
# API
cd server && npm ci && DATABASE_URL=postgres://… APP_ENCRYPTION_KEY=… node --watch src/index.js

# Client
cd web && npm ci && npm run dev
```

`web/vite.config.js` proxies `/api` to `http://api:4000` (override with `API_URL`).

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/ANDROID.md](docs/ANDROID.md).
