package com.storm.liveweather.audio

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import com.storm.liveweather.data.SoundBus
import com.storm.liveweather.data.StormPrefs
import kotlin.math.PI
import kotlin.math.max
import kotlin.math.sin
import kotlin.random.Random

/**
 * Procedural ambient sound for the STORM preview.
 *
 * A single streaming [AudioTrack] is filled by one synthesis thread: filtered
 * noise beds for rain, wind, ocean and crickets, oscillators for birdsong and an
 * envelope-shaped rumble for thunder. Nothing is downloaded and no audio files
 * ship with the app, so the ambience costs no data and follows the weather with
 * no loading gap. Every source has its own gain under one master mute.
 *
 * Live wallpapers cannot play audio reliably (Android gives wallpaper services
 * no dependable audio focus), so this engine runs in the STORM app preview.
 */
class AmbientSoundEngine private constructor(context: Context) {

    private val prefs = StormPrefs.of(context.applicationContext)
    private val rnd = Random(System.nanoTime())

    @Volatile private var running = false
    private var thread: Thread? = null

    // weather-driven levels, 0..1
    @Volatile private var levelRain = 0f
    @Volatile private var levelWind = 0f
    @Volatile private var levelOcean = 0f
    @Volatile private var levelBirds = 0f
    @Volatile private var levelNight = 0f
    @Volatile private var levelThunder = 0f

    // user settings
    @Volatile private var master = 0.7f
    @Volatile private var muted = true
    @Volatile private var enabled: Map<String, Boolean> = emptyMap()
    @Volatile private var volume: Map<String, Float> = emptyMap()

    // preview override
    @Volatile private var previewBus: String? = null
    @Volatile private var previewUntil = 0L

    // per-buffer gains
    private var gRain = 0f
    private var gWind = 0f
    private var gOcean = 0f
    private var gNight = 0f
    private var gBirds = 0f
    private var gThunder = 0f

    // synth state
    private var brown = 0f
    private var brown2 = 0f
    private var rainLp = 0f
    private var rainPrev = 0f
    private var windLp = 0f
    private var oceanLp = 0f
    private var windPhase = 0.0
    private var oceanPhase = 0.0
    private var nightPhase = 0.0
    private var birdPhase = 0.0
    private var birdFreq = 2400.0
    private var birdEnv = 0f
    private var thunderEnv = 0f
    private var birdCountdown = 0
    private var thunderCountdown = 0
    private var sampleIndex = 0L

    fun refresh() {
        master = prefs.soundMaster
        muted = prefs.soundMuted
        enabled = SoundBus.values().associate { it.id to prefs.soundEnabled(it.id) }
        volume = SoundBus.values().associate { it.id to prefs.soundVolume(it.id) }
    }

    /** Points the mix at the weather the scene is showing. Never invents conditions. */
    fun setWeather(moodId: String, isDay: Boolean, wind: Float, hasWater: Boolean) {
        levelRain = when (moodId) {
            "storm" -> 0.9f
            "rain" -> 0.62f
            "cloudy" -> 0.05f
            else -> 0f
        }
        levelWind = (0.06f + wind * 0.5f + if (moodId == "storm") 0.25f else 0f).coerceIn(0f, 1f)
        levelOcean = if (hasWater) 0.3f + wind * 0.4f else 0f
        levelBirds = if (isDay && (moodId == "clear" || moodId == "partly") && wind < 0.75f) 0.5f else 0f
        levelNight = if (isDay) 0f else 0.5f
        levelThunder = if (moodId == "storm") 1f else if (moodId == "rain") 0.2f else 0f
    }

    fun setMaster(value: Float) {
        master = value.coerceIn(0f, 1f)
        prefs.soundMaster = master
    }

    fun setMuted(value: Boolean) {
        muted = value
        prefs.soundMuted = value
    }

    fun setEnabled(id: String, on: Boolean) {
        enabled = enabled + (id to on)
        prefs.setSoundEnabled(id, on)
    }

    fun setVolume(id: String, value: Float) {
        val v = value.coerceIn(0f, 1f)
        volume = volume + (id to v)
        prefs.setSoundVolume(id, v)
    }

    fun preview(id: String) {
        previewBus = id
        previewUntil = System.currentTimeMillis() + 4_000L
        if (id == SoundBus.THUNDER.id) triggerThunder()
        if (id == SoundBus.BIRDS.id) triggerBird()
        start()
    }

    @Synchronized
    fun start() {
        if (running) return
        refresh()
        running = true
        thread = Thread { loop() }.apply {
            isDaemon = true
            start()
        }
    }

    @Synchronized
    fun stop() {
        running = false
        previewBus = null
        thread = null
    }

    fun isRunning(): Boolean = running

    private fun loop() {
        val sr = SAMPLE_RATE
        val minBytes = AudioTrack.getMinBufferSize(
            sr,
            AudioFormat.CHANNEL_OUT_MONO,
            AudioFormat.ENCODING_PCM_16BIT,
        )
        val bufferBytes = max(minBytes, sr / 5 * 2)
        val track = try {
            AudioTrack.Builder()
                .setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                        .build()
                )
                .setAudioFormat(
                    AudioFormat.Builder()
                        .setSampleRate(sr)
                        .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                        .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                        .build()
                )
                .setBufferSizeInBytes(bufferBytes)
                .setTransferMode(AudioTrack.MODE_STREAM)
                .build()
        } catch (e: Throwable) {
            running = false
            return
        }

        val samples = ShortArray(bufferBytes / 2)
        birdCountdown = sr * 2
        thunderCountdown = sr * 8
        try {
            track.play()
            while (running) {
                updateGains()

                if (levelThunder > 0.4f) {
                    thunderCountdown -= samples.size
                    if (thunderCountdown <= 0 && thunderEnv <= 0.0001f) {
                        triggerThunder()
                        thunderCountdown = sr * (14 + rnd.nextInt(22))
                    }
                } else {
                    thunderCountdown = sr * 8
                }

                if (gBirds > 0f && birdEnv <= 0.0001f) {
                    birdCountdown -= samples.size
                    if (birdCountdown <= 0) {
                        triggerBird()
                        birdCountdown = sr * (3 + rnd.nextInt(5))
                    }
                }

                for (i in samples.indices) samples[i] = nextSample(sr)
                if (track.write(samples, 0, samples.size) < 0) break
            }
        } catch (e: Throwable) {
            // A device can revoke audio focus at any time; the engine simply stops.
        } finally {
            running = false
            try {
                track.stop()
            } catch (ignored: Throwable) {
            }
            track.release()
        }
    }

    private fun updateGains() {
        val now = System.currentTimeMillis()
        val preview = if (previewBus != null && now < previewUntil) previewBus else null
        val on = running && !muted
        gRain = if (on) bus("rain", levelRain, preview) else 0f
        gWind = if (on) bus("wind", levelWind, preview) else 0f
        gOcean = if (on) bus("ocean", levelOcean, preview) else 0f
        gNight = if (on) bus("night", levelNight, preview) else 0f
        gBirds = if (on) bus("birds", levelBirds, preview) else 0f
        gThunder = if (on) bus("thunder", levelThunder, preview) else 0f
    }

    private fun bus(id: String, level: Float, preview: String?): Float {
        if (level <= 0f && preview != id) return 0f
        if ((enabled[id] ?: true).not() && preview != id) return 0f
        val v = volume[id] ?: 0.5f
        val effective = if (preview == id) 0.85f else level
        return effective * v * master * 0.7f
    }

    private fun triggerThunder() {
        thunderEnv = 0.9f
    }

    private fun triggerBird() {
        birdEnv = 0.45f
        birdFreq = 2200.0 + rnd.nextDouble() * 900.0
    }

    private fun nextSample(sr: Int): Short {
        val white = rnd.nextFloat() * 2f - 1f
        brown = (brown + 0.02f * white) / 1.02f
        brown2 = (brown2 + 0.02f * white) / 1.02f

        var out = 0f

        if (gRain > 0f) {
            rainLp += 0.35f * (white - rainLp)
            val hp = rainLp - rainPrev
            rainPrev = rainLp
            out += hp * gRain * 0.55f
        }

        if (gWind > 0f) {
            windPhase += TWO_PI * 0.09 / sr
            val lfo = 0.6f + 0.4f * sin(windPhase).toFloat()
            windLp += 0.03f * (brown - windLp)
            out += windLp * lfo * gWind
        }

        if (gOcean > 0f) {
            oceanPhase += TWO_PI * 0.06 / sr
            val lfo = 0.55f + 0.45f * sin(oceanPhase).toFloat()
            oceanLp += 0.02f * (brown2 - oceanLp)
            out += oceanLp * lfo * gOcean
        }

        if (gNight > 0f) {
            nightPhase += TWO_PI * 4300.0 / sr
            val chirp = 0.5f + 0.5f * sin(TWO_PI * 6.0 * sampleIndex / sr).toFloat()
            out += sin(nightPhase).toFloat() * chirp * gNight * 0.06f
        }

        if (gBirds > 0f && birdEnv > 0f) {
            birdPhase += TWO_PI * birdFreq / sr
            out += sin(birdPhase).toFloat() * birdEnv * gBirds * 0.22f
        }

        if (thunderEnv > 0.0001f) {
            out += brown * thunderEnv * gThunder * 1.1f
            thunderEnv *= 0.9994f
        }

        birdEnv *= 0.99993f
        sampleIndex++
        return (out.coerceIn(-1f, 1f) * Short.MAX_VALUE).toInt().toShort()
    }

    companion object {
        private const val SAMPLE_RATE = 22_050
        private const val TWO_PI = 2.0 * PI

        @Volatile
        private var instance: AmbientSoundEngine? = null

        fun of(context: Context): AmbientSoundEngine {
            instance?.let { return it }
            synchronized(this) {
                instance?.let { return it }
                val created = AmbientSoundEngine(context.applicationContext)
                instance = created
                return created
            }
        }
    }
}
