package com.storm.liveweather.ui

import android.content.Context
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.storm.liveweather.audio.AmbientSoundEngine
import com.storm.liveweather.data.CollectionInfo
import com.storm.liveweather.data.Mood
import com.storm.liveweather.data.Quality
import com.storm.liveweather.data.SceneCatalog
import com.storm.liveweather.data.SceneState
import com.storm.liveweather.data.SoundBus
import com.storm.liveweather.data.StormLocation
import com.storm.liveweather.data.StormPrefs
import com.storm.liveweather.data.TimeMode
import com.storm.liveweather.data.WeatherNow
import com.storm.liveweather.weather.WeatherRepository
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch

/** The single source of truth the Compose screens read; every change is persisted. */
class StormState(context: Context) {

    private val appContext = context.applicationContext
    private val prefs = StormPrefs.of(appContext)
    private val sound = AmbientSoundEngine.of(appContext)

    var locationId by mutableStateOf(prefs.locationId)
        private set
    var mode by mutableStateOf(prefs.mode)
        private set
    var moodId by mutableStateOf(prefs.mood)
        private set
    var timeId by mutableStateOf(prefs.timeMode)
        private set
    var quality by mutableStateOf(Quality.fromId(prefs.quality))
        private set
    val battery: Boolean get() = quality.lightParticles

    var soundMaster by mutableStateOf(prefs.soundMaster)
        private set
    var soundMuted by mutableStateOf(prefs.soundMuted)
        private set
    var soundEnabled by mutableStateOf(
        SoundBus.values().associate { it.id to prefs.soundEnabled(it.id) }
    )
        private set
    var soundVolume by mutableStateOf(
        SoundBus.values().associate { it.id to prefs.soundVolume(it.id) }
    )
        private set
    var weather by mutableStateOf(
        WeatherRepository.cached(appContext, SceneCatalog.byId(appContext, prefs.locationId))
    )
        private set
    var loading by mutableStateOf(false)
        private set
    var weatherError by mutableStateOf(false)
        private set

    val location: StormLocation get() = SceneCatalog.byId(appContext, locationId)
    val locations: List<StormLocation> get() = SceneCatalog.locations(appContext)
    val collections: List<CollectionInfo> get() = SceneCatalog.collections(appContext)
    val attribution: String get() = SceneCatalog.attribution(appContext)

    val mood: Mood get() = SceneState.mood(mode, moodId, weather)
    val time: TimeMode get() = SceneState.time(mode, timeId, weather)
    val isLive: Boolean get() = SceneState.isLive(mode, weather)
    val isAuto: Boolean get() = mode == StormPrefs.MODE_AUTO

    fun chooseLocation(id: String) {
        locationId = id
        prefs.locationId = id
        val loc = SceneCatalog.byId(appContext, id)
        weather = WeatherRepository.cached(appContext, loc) ?: WeatherRepository.cachedOrStale(appContext, loc)
        weatherError = false
    }

    fun chooseMode(value: String) {
        mode = value
        prefs.mode = value
    }

    fun chooseMood(id: String) {
        moodId = id
        prefs.mood = id
    }

    fun chooseTime(id: String) {
        timeId = id
        prefs.timeMode = id
    }

    fun chooseQuality(value: Quality) {
        quality = value
        prefs.quality = value.id
        prefs.batterySaver = value.lightParticles
    }

    /* ------------------------------------------------------------ ambience */

    fun updateSoundMaster(value: Float) {
        soundMaster = value.coerceIn(0f, 1f)
        prefs.soundMaster = soundMaster
        sound.setMaster(soundMaster)
    }

    fun updateSoundMuted(muted: Boolean) {
        soundMuted = muted
        prefs.soundMuted = muted
        sound.setMuted(muted)
        if (muted) sound.stop() else sound.start()
        syncSound()
    }

    fun setSoundEnabled(id: String, on: Boolean) {
        soundEnabled = soundEnabled + (id to on)
        prefs.setSoundEnabled(id, on)
        sound.setEnabled(id, on)
    }

    fun setSoundVolume(id: String, value: Float) {
        soundVolume = soundVolume + (id to value.coerceIn(0f, 1f))
        prefs.setSoundVolume(id, value)
        sound.setVolume(id, value)
    }

    fun previewSound(id: String) {
        if (soundMuted) updateSoundMuted(false)
        sound.preview(id)
    }

    /** Re-points the ambience at the weather the scene is currently showing. */
    fun syncSound() {
        sound.setWeather(
            moodId = mood.id,
            isDay = time != TimeMode.NIGHT,
            wind = ((weather?.windKph ?: 10.0) / 45.0).toFloat().coerceIn(0f, 1f),
            hasWater = location.scene.water.isNotEmpty() && location.scene.water != "none",
        )
    }

    fun startSound() {
        sound.refresh()
        syncSound()
        if (!soundMuted) sound.start()
    }

    fun stopSound() {
        sound.stop()
    }

    fun refresh(scope: CoroutineScope) {
        if (loading || !isAuto) return
        val loc = location
        loading = true
        scope.launch {
            val fresh = WeatherRepository.refresh(appContext, loc)
            if (fresh != null) {
                weather = fresh
                weatherError = false
            } else {
                weather = WeatherRepository.cachedOrStale(appContext, loc)
                weatherError = true
            }
            loading = false
        }
    }
}
