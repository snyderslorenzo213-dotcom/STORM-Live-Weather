package com.storm.liveweather.data

import android.content.Context
import android.content.SharedPreferences

/** Small persisted settings store: chosen scene, wallpaper mode and the weather cache. */
class StormPrefs private constructor(private val sp: SharedPreferences) {

    var locationId: String
        get() = sp.getString(KEY_LOCATION, "cape-town") ?: "cape-town"
        set(value) = sp.edit().putString(KEY_LOCATION, value).apply()

    /** "auto" follows the real forecast; "manual" pins the chosen scene. */
    var mode: String
        get() = sp.getString(KEY_MODE, MODE_AUTO) ?: MODE_AUTO
        set(value) = sp.edit().putString(KEY_MODE, value).apply()

    var mood: String
        get() = sp.getString(KEY_MOOD, Mood.CLEAR.id) ?: Mood.CLEAR.id
        set(value) = sp.edit().putString(KEY_MOOD, value).apply()

    var timeMode: String
        get() = sp.getString(KEY_TIME, TimeMode.AUTO.name) ?: TimeMode.AUTO.name
        set(value) = sp.edit().putString(KEY_TIME, value).apply()

    var batterySaver: Boolean
        get() = sp.getBoolean(KEY_BATTERY, false)
        set(value) = sp.edit().putBoolean(KEY_BATTERY, value).apply()

    /** Raw JSON of the last successful Open-Meteo response, plus its location and age. */
    var weatherJson: String?
        get() = sp.getString(KEY_WEATHER_JSON, null)
        set(value) = sp.edit().putString(KEY_WEATHER_JSON, value).apply()

    var weatherLocationId: String?
        get() = sp.getString(KEY_WEATHER_LOCATION, null)
        set(value) = sp.edit().putString(KEY_WEATHER_LOCATION, value).apply()

    var weatherFetchedAt: Long
        get() = sp.getLong(KEY_WEATHER_AT, 0L)
        set(value) = sp.edit().putLong(KEY_WEATHER_AT, value).apply()

    fun registerListener(listener: SharedPreferences.OnSharedPreferenceChangeListener) {
        sp.registerOnSharedPreferenceChangeListener(listener)
    }

    fun unregisterListener(listener: SharedPreferences.OnSharedPreferenceChangeListener) {
        sp.unregisterOnSharedPreferenceChangeListener(listener)
    }

    companion object {
        const val MODE_AUTO = "auto"
        const val MODE_MANUAL = "manual"

        private const val KEY_LOCATION = "location_id"
        private const val KEY_MODE = "wallpaper_mode"
        private const val KEY_MOOD = "manual_mood"
        private const val KEY_TIME = "time_mode"
        private const val KEY_BATTERY = "battery_saver"
        private const val KEY_WEATHER_JSON = "weather_json"
        private const val KEY_WEATHER_LOCATION = "weather_location"
        private const val KEY_WEATHER_AT = "weather_at"

        @Volatile
        private var instance: StormPrefs? = null

        fun of(context: Context): StormPrefs {
            instance?.let { return it }
            synchronized(this) {
                instance?.let { return it }
                val created = StormPrefs(
                    context.applicationContext.getSharedPreferences("storm", Context.MODE_PRIVATE)
                )
                instance = created
                return created
            }
        }
    }
}
