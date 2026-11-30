# EVA's voice

EVA's default voice identity is a warm South African English female voice, with
Afrikaans as a second voice. This document records what each part of that
identity actually is, so nothing is claimed as working before it is heard.

## Three different things

| Term | Meaning | Where it is shown |
| --- | --- | --- |
| **Configured** | A voice engine or key is saved for the account | Voice settings, engine pills |
| **Generated** | The engine returned audio for a piece of text | Server response to `/api/voice/speak` |
| **Operational** | The audio actually played back and was heard | "Preview played with …" after a preview finishes |

A saved Azure key is *configured*, not operational. Only a preview that plays
end to end (or a spoken chat reply) makes a voice operational, and that status
is per session — EVA never claims a voice works because a key exists.

## Providers investigated

| Provider | South African voice | Notes |
| --- | --- | --- |
| **Azure AI Speech** | `en-ZA-LeahNeural` (female), `af-ZA-AdriNeural` (female) | The only mainstream neural provider shipping both South African English and Afrikaans female voices. Integrated: add key + region in Voice settings. |
| **Amazon Polly** | `Ayanda` (en-ZA, female; neural and generative) | A good alternative; not integrated yet. |
| **Google Cloud TTS** | `af-ZA-Standard-A` (female); en-ZA coverage is limited | Not integrated. |
| **Device / browser** | Depends on the OS voice pack | Used by default. On many desktops no `en-ZA` voice is installed, so EVA reports "not installed" and falls back to another English female voice. |
| **Piper** | Whatever voice model you serve | Existing integration; `en_ZA` Piper models exist but quality varies. |
| **ElevenLabs / other cloning** | Custom voice | Could approximate a Cape Coloured accent, but requires a consented voice sample and a paid account; not integrated. |

**Honest limitation:** no provider sells a dedicated Cape Coloured voice. The
closest authentic option is a South African English neural voice (Leah on
Azure, Ayanda on Polly). EVA's copy says this plainly instead of pretending the
accent is exact.

## What is implemented

- Default preferences: `lang: en-ZA`, `accent: South African English`,
  `engine: auto`.
- Automatic voice selection prefers an exact `en-ZA` device voice, then a
  female voice in the same language, before any other voice.
- Afrikaans (`af-ZA`) is selectable as an accent/recognition language, and
  Azure's Afrikaans voice is offered alongside Leah.
- Engine choice: Automatic (server voice if configured, else device), Device
  voice, Azure Speech, Piper server.
- Controls: pitch, speed, volume, voice list, voice preview, stop/interrupt.
  Interruption stops both device speech and server audio.
- The system prompt tells EVA she speaks South African English by default and
  switches to Afrikaans naturally when the user does.

## Setting up the authentic voice

1. Create an Azure Speech resource (any region, e.g. `southafricanorth`).
2. In **Voice → Azure Speech**, paste the subscription key and region, choose
   Leah (English) or Adri (Afrikaans), and save.
3. Press **Test Azure voice**. Only after it plays is the voice operational.
4. Chat replies now use that voice; changing the engine to *Device voice*
   returns to the local voice.
