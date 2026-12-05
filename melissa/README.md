# MELISSA

A personal AI companion with memory, voice and a South African soul.

- **Front end:** React + Vite, mobile-first PWA (`web/`), served on port 3000.
- **API:** Node + Express with Server-Sent Events for streaming replies (`server/`).
- **Database:** PostgreSQL. Schema is applied idempotently on boot (`server/src/schema.sql`).
- **AI:** a local Ollama model (`qwen2.5:3b`) running inside the compose stack. No API keys,
  no developer accounts, no per-request cost.

## What works

- Streaming conversation with a persistent, per-conversation history.
- Melissa's personality: warmth, playfulness and directness dials; English, Afrikaans and
  Kaaps, with the reply language decided per message.
- Memory book: explicit "remember that…" captures plus quiet, grounded extraction of durable
  facts. Pause it, pin memories, edit or delete any of them.
- Reminders: parsed deterministically from chat ("remind me to call Mom tomorrow at 6pm") and
  available manually. In-app toasts plus OS notifications while the app is open.
- Tasks, notes and a daily plan generated from what is actually on your list.
- Proactive suggestions, with a deterministic fallback when the model is still waking up.
- Voice: browser speech recognition for input and speech synthesis for spoken replies,
  including hands-free "Melissa…" listening where the browser supports it.
- Backup and restore as a single JSON file, plus memory/conversation wipe controls.
- Business settings, accent colour, and a custom avatar/identity.

## Local development

The app is run by the Base44 environment compose file, not by a repo compose file. From a
machine with Docker:

```bash
docker compose -f docker-compose.base44.yml up -d
```

Then open <http://localhost:3000>.

## Notes

- The first boot downloads the language model (~1.9 GB) into a named volume. The chat screen
  shows "Waking up…" until it is ready.
- Spoken replies use the browser's own speech engine, so the available voices depend on the
  device. Voice input needs Chrome on Android; typing works everywhere.
- Reminder notifications fire while MELISSA is open or in a background tab. True background
  push would need a push service.
