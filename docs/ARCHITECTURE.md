# EVA architecture

## Layers

```
web/ (React + Vite, port 3000)
  └── /api proxy ─────────────► server/ (Express, port 4000)
                                   ├── PostgreSQL (users, conversations, memories, files, plugins…)
                                   ├── /data/files (uploads + generated images, private)
                                   └── AI providers (OpenAI-compatible, Anthropic, Ollama)
```

The client never holds credentials. All provider calls happen on the server; the browser only receives streamed text and metadata.

## Intelligence engine

- `server/src/ai/router.js` — resolves a provider + model for a task, builds a candidate list (explicit override → user route → cloud → local → fallback) and streams with fallback only before the first token, so answers are never duplicated.
- `openai.js` — any `/chat/completions` API, SSE streaming, tool calls, model discovery.
- `anthropic.js` — Messages API streaming. Tool calling is documented as OpenAI-compatible/local only.
- `ollama.js` — local `/api/chat` streaming, plus model management (list, pull, delete, running processes) used by Offline AI.
- `tools.js` — built-in tools (time, exact arithmetic, memory search/save, file read, web fetch) filtered by the user's permissions.
- `prompts.js` — EVA's identity, honesty contract, mode style, language, memory context, research citation rules and adult-mode safeguards.

## Data model (PostgreSQL)

`users`, `sessions`, `user_preferences` (voice/avatar/device/privacy JSONB), `providers`, `model_routes`, `conversations`, `messages`, `memories`, `files`, `plugins`, `mcp_servers`, `actions`, `integrations`, `audit_log`.

Every table that stores user content has a `user_id` foreign key with `on delete cascade`, and every route filters by the authenticated user.

## Streaming protocol

`POST /api/chat/stream` returns SSE frames: `meta`, `route`, `delta`, `tool`, `usage`, `done`, `error`. The server persists the user turn before streaming and the assistant turn after, including tool traces. A disconnected client still gets its partial answer saved.

## Memory

- Explicit: the user adds/edits memories, or asks EVA to remember (tool `memory_save`).
- Derived: "Summarise conversation" asks the summarisation route to extract durable facts as JSON, which are inserted after the model returns.
- Retrieval: keyword-matched approved memories plus pinned ones, injected into the system prompt. Paused/disabled memory is stated to the model so it never pretends to remember.

## Voice

- Browser: Web Speech API for recognition and synthesis, with a Web Audio input meter.
- Native: the Android shell exposes `EvaNative.speak/startListening/stopListening` and dispatches `eva:native-speech` events; `useVoice` prefers the bridge when present.
- Server: Whisper-compatible `/v1/audio/transcriptions` proxy and Piper-compatible TTS proxy.

## Plugins and MCP

Plugins declare permissions at install; the user must grant each one. Built-in plugins execute server-side tools. The HTTP bridge calls a user-owned endpoint. External calls create a single-use approval record and require a second request carrying the approved `actionId`. Plugin/MCP output is treated as untrusted data, never appended to the system prompt.

## Security notes

- AES-256-GCM encryption (`APP_ENCRYPTION_KEY`) for provider keys, integration keys, plugin configs and MCP headers.
- CSRF guard: mutating requests must send `x-eva-client: web`.
- Auth rate limiting on register/login/PIN.
- SSRF guard on all user-supplied URLs.
- File uploads are capped at 25 MB and served only through authenticated endpoints.
